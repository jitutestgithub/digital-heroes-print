-- =====================================================================
-- Digital Heroes web-to-print — database schema (Supabase / Postgres)
-- Run once in the Supabase SQL editor of the NEW project.
-- Money is stored as integer minor units (pence) — never floats.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------- enums -----------------------------------------------------
create type user_role as enum ('customer', 'admin');

-- The production pipeline from PRD §11, in order.
create type order_status as enum
  ('quote', 'order', 'artwork', 'proof', 'production', 'completed');

create type proof_status as enum ('pending', 'approved', 'changes_requested', 'superseded');
create type file_kind as enum ('print_pdf', 'print_png', 'csv_row', 'invoice', 'proof_preview', 'upload');

-- ---------- profiles (1:1 with auth.users) ----------------------------
create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  full_name   text,
  role        user_role not null default 'customer',
  -- future: corporate / multi-account ordering (PRD §14)
  organisation_id uuid,
  created_at  timestamptz not null default now()
);

-- Create a profile automatically on signup. Role is ALWAYS 'customer' here;
-- admins are promoted manually (see seed.sql). Never trust client metadata for role.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name');
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function handle_new_user();

-- security definer helper avoids recursive RLS on profiles
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------- catalogue --------------------------------------------------
-- Six divisions. Adding a 7th = inserting a row, no code change (PRD §14).
create table divisions (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  name        text not null,
  tagline     text,
  sort_order  int not null default 0,
  is_live     boolean not null default false,   -- false => "coming soon" tile
  created_at  timestamptz not null default now()
);

-- ONE product models many variants (PRD §4). Sizes/materials are parameters,
-- not rows. `config` drives both the configurator UI and the pricing engine:
-- {
--   "sizing": { "min_w_mm":10,"max_w_mm":500,"min_h_mm":10,"max_h_mm":500,"default_w_mm":50,"default_h_mm":50 },
--   "materials": [{ "key":"vinyl","label":"Gloss vinyl","multiplier":1.0 }],
--   "orientations": ["portrait","landscape"],
--   "pricing": { "base_pence":15, "per_cm2_pence":0.9, "min_order_pence":500,
--                "discount_tiers":[{"min_qty":100,"percent":10},{"min_qty":500,"percent":20}],
--                "vat_rate":0.20 },
--   "qty": { "min":1, "max":100000 }
-- }
create table products (
  id          uuid primary key default gen_random_uuid(),
  division_id uuid not null references divisions(id),
  slug        text unique not null,
  name        text not null,
  description text,
  config      jsonb not null,
  supports_csv_merge boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Designer templates: print area + placeholders with fitting rules (PRD §4/§7).
-- print_area/safe zone are in mm relative to the trimmed product size.
-- placeholders: [{ "key":"number","x":..,"y":..,"w":..,"h":..,
--                  "fit":{"shrink_to_fit":true,"tracking":0,"min_font":8,"max_font":120},
--                  "default_text":"123" }]
create table templates (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references products(id) on delete cascade,
  name        text not null,
  bleed_mm    numeric not null default 3,
  dpi         int not null default 300,
  placeholders jsonb not null default '[]',
  is_active   boolean not null default true
);

create table gallery_items (
  id          uuid primary key default gen_random_uuid(),
  division_id uuid not null references divisions(id),
  title       text not null,
  image_url   text not null,
  sort_order  int not null default 0
);

-- ---------- customer artwork ------------------------------------------
create table designs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  product_id  uuid not null references products(id),
  name        text not null,
  source      text not null check (source in ('designer', 'upload')),
  -- designer state: [{type:'text'|'image',x,y,w,h,rotation,...}] in mm
  canvas      jsonb,
  config      jsonb,                -- size/material/orientation used
  upload_path text,                 -- storage path when source = 'upload'
  preview_path text,                -- rendered PNG of the artwork (proof preview)
  is_saved    boolean not null default false,  -- shown in "saved designs"
  created_at  timestamptz not null default now()
);

-- ---------- orders ------------------------------------------------------
create sequence order_number_seq start 1001;

create table orders (
  id            uuid primary key default gen_random_uuid(),
  order_number  int unique not null default nextval('order_number_seq'),
  user_id       uuid not null references profiles(id),
  product_id    uuid not null references products(id),
  design_id     uuid references designs(id),
  status        order_status not null default 'order',
  config        jsonb not null,         -- snapshot: w, h, material, orientation
  quantity      int not null check (quantity > 0),
  -- price snapshot (integer pence). Totals are VAT-inclusive.
  unit_price_pence   int not null,
  discount_percent   numeric not null default 0,
  total_pence        int not null,
  vat_pence          int not null,
  currency      text not null default 'GBP',
  stripe_session_id  text unique,
  stripe_payment_intent text,
  paid_at       timestamptz,
  csv_path      text,                   -- uploaded variable-data CSV
  reorder_of    uuid references orders(id),
  organisation_id uuid,                 -- future corporate ordering
  archived      boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on orders (user_id);
create index on orders (status);
create index on orders (created_at desc);

create table order_status_history (
  id         bigserial primary key,
  order_id   uuid not null references orders(id) on delete cascade,
  from_status order_status,
  to_status  order_status not null,
  changed_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

-- ---------- proofs (PRD §8) -------------------------------------------
create table proofs (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references orders(id) on delete cascade,
  version     int not null,                          -- v1, v2, ...
  preview_path text not null,                        -- rendered proof image
  canvas      jsonb,                                 -- design snapshot for this version
  status      proof_status not null default 'pending',
  created_at  timestamptz not null default now(),
  unique (order_id, version)
);

-- Immutable approval log: who approved/requested changes on which version, when.
create table proof_events (
  id         bigserial primary key,
  proof_id   uuid not null references proofs(id) on delete cascade,
  order_id   uuid not null references orders(id) on delete cascade,
  actor_id   uuid not null references profiles(id),
  action     text not null check (action in ('submitted', 'approved', 'changes_requested')),
  note       text,
  created_at timestamptz not null default now()
);

-- ---------- generated files -------------------------------------------
-- path convention: orders/{OrderID}/{OrderID}_{ProductType}_{YYYYMMDD}_{Output}
create table order_files (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references orders(id) on delete cascade,
  kind       file_kind not null,
  storage_path text not null,
  file_name  text not null,
  created_at timestamptz not null default now()
);

-- ---------- notifications outbox (email) ------------------------------
create table notifications (
  id         bigserial primary key,
  user_id    uuid references profiles(id),
  order_id   uuid references orders(id),
  kind       text not null,
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- ROW LEVEL SECURITY — role separation (PRD §3 / §10)
-- Customers only ever see their own rows and NEVER production files.
-- Server routes use the service-role key for trusted writes (payment
-- webhook, print-file generation); the browser only has the anon key.
-- =====================================================================
alter table profiles            enable row level security;
alter table divisions           enable row level security;
alter table products            enable row level security;
alter table templates           enable row level security;
alter table gallery_items       enable row level security;
alter table designs             enable row level security;
alter table orders              enable row level security;
alter table order_status_history enable row level security;
alter table proofs              enable row level security;
alter table proof_events        enable row level security;
alter table order_files         enable row level security;
alter table notifications       enable row level security;

-- profiles
create policy "own profile read"   on profiles for select using (id = auth.uid() or is_admin());
-- a customer may edit their own profile but NOT escalate their role
create policy "own profile update" on profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from profiles where id = auth.uid()));
create policy "admin manage profiles" on profiles for all using (is_admin()) with check (is_admin());

-- public catalogue: anyone (incl. anonymous visitors) can read; only admins write
create policy "public read divisions" on divisions for select using (true);
create policy "public read products"  on products  for select using (is_active or is_admin());
create policy "public read templates" on templates for select using (is_active or is_admin());
create policy "public read gallery"   on gallery_items for select using (true);
create policy "admin write divisions" on divisions for all using (is_admin()) with check (is_admin());
create policy "admin write products"  on products  for all using (is_admin()) with check (is_admin());
create policy "admin write templates" on templates for all using (is_admin()) with check (is_admin());
create policy "admin write gallery"   on gallery_items for all using (is_admin()) with check (is_admin());

-- designs: owner full control, admin read
create policy "own designs" on designs for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "admin read designs" on designs for select using (is_admin());

-- orders: owner reads; inserts happen server-side (service role) after payment
create policy "own orders read" on orders for select using (user_id = auth.uid() or is_admin());
create policy "admin update orders" on orders for update using (is_admin()) with check (is_admin());

create policy "own history read" on order_status_history for select
  using (is_admin() or exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));

-- proofs: owner can read; approval goes through a server route that enforces rules
create policy "own proofs read" on proofs for select
  using (is_admin() or exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "admin write proofs" on proofs for all using (is_admin()) with check (is_admin());

create policy "own proof events read" on proof_events for select
  using (is_admin() or exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()));

-- order files: customers see ONLY invoices & proof previews, never print/production files
create policy "customer safe files" on order_files for select
  using (
    is_admin()
    or (kind in ('invoice', 'proof_preview', 'upload')
        and exists (select 1 from orders o where o.id = order_id and o.user_id = auth.uid()))
  );
create policy "admin write files" on order_files for all using (is_admin()) with check (is_admin());

create policy "own notifications" on notifications for select using (user_id = auth.uid() or is_admin());

-- =====================================================================
-- DB-level APPROVAL GATE (PRD §8): print files may exist/unlock only when
-- the order has an approved proof. Enforced here so no API bug can bypass it.
-- =====================================================================
create or replace function order_is_print_ready(p_order uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from proofs where order_id = p_order and status = 'approved');
$$;

create or replace function enforce_print_gate() returns trigger
language plpgsql as $$
begin
  if new.kind in ('print_pdf', 'print_png', 'csv_row') and not order_is_print_ready(new.order_id) then
    raise exception 'Print files cannot be generated before a proof is approved';
  end if;
  return new;
end $$;

create trigger print_gate before insert on order_files
  for each row execute function enforce_print_gate();

-- keep updated_at fresh
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger orders_touch before update on orders
  for each row execute function touch_updated_at();

-- Storage buckets are created in seed.sql (private; access via signed URLs).

-- ---------- table privileges (see grants.sql for the explanation) ----------
grant usage on schema public to anon, authenticated, service_role;

grant select on divisions, products, templates, gallery_items to anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

-- tables/sequences created later by the same role get the same treatment
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
