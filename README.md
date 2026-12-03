# Digital Heroes Print

A subscription-free web-to-print platform for six print divisions: Labels & Stickers, Race & Event Numbers,
MTB Boards, Stamps, Trophies and Laser-cut work. Customers configure a product, see the price live, design inside the
print area (text, images, shapes, undo/redo, auto-fit placeholders), approve a versioned proof and pay per order. Staff run every job through an admin pipeline.

Built for the Digital Heroes PRD (Level 2). Judgement calls are in [DECISIONS.md](DECISIONS.md).

## Stack

Next.js 16 (App Router) · React · Tailwind · Supabase (Postgres, Auth, Storage, RLS) · Stripe Checkout (one-off payments)
· Konva (editor) · pdf-lib + @napi-rs/canvas (print files) · Resend (email, optional).

## Run locally

```bash
npm install
cp .env.example .env.local     # then fill it in (see below)
npm run dev                    # http://localhost:3000
npm test                       # pricing, designer, print engine, admin, reports, email logic
```

With no Supabase env the storefront still renders from a built-in catalogue (browse, configure, price, design).
Login, checkout, proofs and the dashboards need Supabase.

## Set up the backend (new Supabase project)

1. Create a **new** Supabase project (not a personal or existing one).
2. SQL Editor: run [`supabase/schema.sql`](supabase/schema.sql), then [`supabase/seed.sql`](supabase/seed.sql).
   (`schema.sql` ends with table GRANTs, which new Supabase projects need before any API call works; the same block is in [`supabase/grants.sql`](supabase/grants.sql) if you ever need to re-run it alone. RLS still limits every row.)
   The seed creates the six divisions, one product per division with templates, and the three private storage buckets
   (`uploads`, `proofs`, `print`).
3. Settings → API: copy the project URL, anon key and service-role key into `.env.local`.
4. Sign up once in the app, then promote yourself to admin (signup can only ever create customers, by design):

   ```sql
   update profiles set role = 'admin' where email = 'you@example.com';
   ```

## Environment variables

Never commit `.env.local`. Set the same values in Vercel → Project → Settings → Environment Variables.

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | browser + server | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server | Public key, RLS applies |
| `SUPABASE_SERVICE_ROLE_KEY` | **server only** | Bypasses RLS: webhook, print files, admin APIs |
| `STRIPE_SECRET_KEY` | server only | Stripe **secret** API key (`sk_test_…`), not the webhook secret |
| `STRIPE_WEBHOOK_SECRET` | server only | Webhook signing secret (`whsec_…`); verifies Stripe webhooks |
| `NEXT_PUBLIC_SITE_URL` | both | Public URL incl. `https://`, no trailing slash (Stripe return URLs, email links). Public by design, so on Vercel use type Config |
| `RESEND_API_KEY`, `EMAIL_FROM` | server only | Email delivery. Without them emails queue in `notifications` unsent. With Resend's shared `onboarding@resend.dev` sender, mail only reaches the Resend account owner's address; verify a domain to email anyone |

Stripe webhook: point it at `https://<your-domain>/api/stripe/webhook` with the `checkout.session.completed` event.
Locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.
With no Stripe key in development, checkout uses a clearly-marked fake payment so the flow can be demoed; in production
it returns 503 instead (DECISIONS 7j).

## Deploy (new Vercel account)

1. Push this repo to GitHub, then in a **new** Vercel account: Add New → Project → import it.
2. Add the environment variables above, set `NEXT_PUBLIC_SITE_URL` to the Vercel URL, and deploy.
   [`vercel.json`](vercel.json) pins server functions to `syd1`; change it to the Vercel region closest to your Supabase project (Supabase → Project Settings → General → Region) so database round trips stay short.
3. Add the Stripe webhook for the deployed URL and put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Create two demo accounts by signing up (a customer and an admin) and promote the admin with the SQL above.

## Project layout

```
supabase/schema.sql      12 tables, enums, RLS policies, triggers (approval gate, role-safe signup)
supabase/seed.sql        divisions, products, templates, storage buckets
src/lib/                 pricing, designer geometry, print engine, CSV merge, invoice, status rules, email
                         (pure functions are shared by browser and server)
src/app/                 storefront, designer, checkout, /account (customer), /admin (staff)
src/app/api/             checkout, Stripe webhook, designs, proof decisions, admin actions, exports
scripts/*.test.ts        unit tests (run with `npm test`)
```

## Data model (summary)

`divisions` → `products` (parameter-driven `config` JSON: sizing, materials, tiers, VAT) → `templates` (bleed, DPI,
placeholder fitting rules). `designs` → `orders` (money in integer pence, VAT-inclusive) → `proofs` (v1, v2…) with
`proof_events` (who approved which version and when) → `order_files` (proof previews, uploads, print PDFs/PNGs, CSV
rows) · `order_status_history` · `notifications` (email outbox) · `profiles` (role). Full definitions and comments are in
`supabase/schema.sql`.

## Security model

- Row Level Security is the boundary: customers only read their own rows and never see production (`print`) files.
- A database trigger enforces the approval gate: print files cannot be inserted without an approved proof.
- Server routes re-validate everything: price is recomputed from the saved design, text is re-measured, objects are
  re-checked against the print area, uploads are content-sniffed, and admin routes re-check the role.
- Files live in private buckets and are served through short-lived signed URLs.

## Verification checklist (after connecting Supabase and Stripe)

Signup/login · configure and live price · volume discount · designer stays inside print area · pay (Stripe test card
`4242 4242 4242 4242`) · proof v1 appears · request changes → admin uploads v2 · approve → print files appear for admin
only · CSV merge on race numbers/MTB boards · reorder · admin pipeline, search, export, archive · mobile layout.
