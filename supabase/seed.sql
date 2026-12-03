-- Run AFTER schema.sql. Seeds the six divisions + one fully configured product per division.

insert into divisions (slug, name, tagline, sort_order, is_live) values
  ('labels-stickers', 'Labels & Stickers',  'Any size, any shape, cut to order',  1, true),
  ('race-numbers',    'Race & Event Numbers','Bulk bibs from a single CSV',        2, true),
  ('mtb-boards',      'MTB Boards',          'Trail-tough number boards',          3, true),
  ('stamps',          'Stamps',              'Crisp custom stamps',                4, true),
  ('trophies',        'Trophies',            'Engraved recognition',               5, true),
  ('laser-cut',       'Laser-cut Work',      'Precision-cut, any material',        6, true);

insert into products (division_id, slug, name, description, supports_csv_merge, config)
select id, 'custom-sticker', 'Custom Sticker',
  'Die-cut stickers in any size. Pick material and quantity — price updates instantly.',
  false,
  '{
    "sizing": {"min_w_mm":10,"max_w_mm":500,"min_h_mm":10,"max_h_mm":500,"default_w_mm":50,"default_h_mm":50},
    "materials": [
      {"key":"gloss-vinyl","label":"Gloss vinyl","multiplier":1.0},
      {"key":"matt-vinyl","label":"Matt vinyl","multiplier":1.1},
      {"key":"holographic","label":"Holographic","multiplier":1.6}
    ],
    "orientations": ["portrait","landscape"],
    "qty": {"min":1,"max":100000},
    "pricing": {"base_pence":12,"per_cm2_pence":0.8,"min_order_pence":500,
      "discount_tiers":[{"min_qty":100,"percent":10},{"min_qty":500,"percent":20},{"min_qty":1000,"percent":30}],
      "vat_rate":0.20}
  }'::jsonb
from divisions where slug = 'labels-stickers';

insert into products (division_id, slug, name, description, supports_csv_merge, config)
select id, 'race-number', 'Race Number Bib',
  'Event bibs with per-runner names and numbers merged from a CSV.',
  true,
  '{
    "sizing": {"min_w_mm":100,"max_w_mm":300,"min_h_mm":80,"max_h_mm":250,"default_w_mm":180,"default_h_mm":140},
    "materials": [
      {"key":"tyvek","label":"Tyvek (tear-proof)","multiplier":1.0},
      {"key":"paper","label":"Coated paper","multiplier":0.7}
    ],
    "orientations": ["landscape","portrait"],
    "qty": {"min":10,"max":50000},
    "pricing": {"base_pence":20,"per_cm2_pence":0.25,"min_order_pence":1500,
      "discount_tiers":[{"min_qty":100,"percent":10},{"min_qty":500,"percent":18},{"min_qty":2000,"percent":25}],
      "vat_rate":0.20}
  }'::jsonb
from divisions where slug = 'race-numbers';

-- Templates: bleed/dpi per product type + placeholder fitting rules (PRD §7)
insert into templates (product_id, name, bleed_mm, dpi, placeholders)
select id, 'Blank sticker', 2, 300,
  '[{"key":"headline","x":5,"y":5,"w":40,"h":20,"default_text":"Your text",
     "fit":{"shrink_to_fit":true,"tracking":0,"min_font":6,"max_font":72}}]'::jsonb
from products where slug = 'custom-sticker';

insert into templates (product_id, name, bleed_mm, dpi, placeholders)
select id, 'Standard bib', 3, 300,
  '[{"key":"number","x":10,"y":30,"w":160,"h":80,"default_text":"123",
     "fit":{"shrink_to_fit":true,"tracking":2,"min_font":24,"max_font":200}},
    {"key":"name","x":10,"y":10,"w":160,"h":20,"default_text":"RUNNER NAME",
     "fit":{"shrink_to_fit":true,"tracking":1,"min_font":8,"max_font":40}}]'::jsonb
from products where slug = 'race-number';


-- Products for the remaining four divisions (parameter-driven, one product per division)
insert into products (division_id, slug, name, description, supports_csv_merge, config)
select id, 'mtb-board', 'MTB Number Board', 'Weatherproof trail number boards. Add a CSV for rider names and numbers.', true, '{"sizing":{"min_w_mm":120,"max_w_mm":300,"min_h_mm":100,"max_h_mm":250,"default_w_mm":200,"default_h_mm":160},"materials":[{"key":"corriflute","label":"Corriflute 3mm","multiplier":1},{"key":"aluminium","label":"Aluminium composite","multiplier":1.9},{"key":"pvc","label":"Rigid PVC","multiplier":1.4}],"orientations":["landscape","portrait"],"qty":{"min":1,"max":5000},"pricing":{"base_pence":150,"per_cm2_pence":0.35,"min_order_pence":1200,"discount_tiers":[{"min_qty":25,"percent":8},{"min_qty":100,"percent":15},{"min_qty":500,"percent":25}],"vat_rate":0.2}}'::jsonb
from divisions where slug = 'mtb-boards';

insert into templates (product_id, name, bleed_mm, dpi, placeholders)
select id, 'MTB board', 3, 300, '[{"key":"name","x":10,"y":10,"w":180,"h":24,"default_text":"RIDER NAME","fit":{"shrink_to_fit":true,"tracking":1,"min_font":8,"max_font":40}},{"key":"number","x":10,"y":34,"w":180,"h":110,"default_text":"42","fit":{"shrink_to_fit":true,"tracking":2,"min_font":24,"max_font":220}}]'::jsonb
from products where slug = 'mtb-board';

insert into products (division_id, slug, name, description, supports_csv_merge, config)
select id, 'custom-stamp', 'Custom Stamp', 'Crisp self-inking stamps in any size, from a signature block to a full address.', false, '{"sizing":{"min_w_mm":15,"max_w_mm":100,"min_h_mm":10,"max_h_mm":70,"default_w_mm":47,"default_h_mm":18},"materials":[{"key":"self-inking","label":"Self-inking","multiplier":1},{"key":"pre-inked","label":"Pre-inked (long life)","multiplier":1.35},{"key":"wood-handle","label":"Wooden handle","multiplier":0.8}],"orientations":["landscape","portrait"],"qty":{"min":1,"max":1000},"pricing":{"base_pence":600,"per_cm2_pence":2.2,"min_order_pence":800,"discount_tiers":[{"min_qty":10,"percent":10},{"min_qty":50,"percent":18},{"min_qty":200,"percent":28}],"vat_rate":0.2}}'::jsonb
from divisions where slug = 'stamps';

insert into templates (product_id, name, bleed_mm, dpi, placeholders)
select id, 'Stamp face', 1, 300, '[{"key":"line1","x":1,"y":1,"w":45,"h":8,"default_text":"YOUR NAME","fit":{"shrink_to_fit":true,"tracking":1,"min_font":4,"max_font":24}},{"key":"line2","x":1,"y":9,"w":45,"h":7,"default_text":"Company Ltd","fit":{"shrink_to_fit":true,"tracking":0,"min_font":3,"max_font":18}}]'::jsonb
from products where slug = 'custom-stamp';

insert into products (division_id, slug, name, description, supports_csv_merge, config)
select id, 'engraved-trophy', 'Engraved Trophy Plaque', 'Engraved plaques and awards. Choose the material, add your wording.', false, '{"sizing":{"min_w_mm":60,"max_w_mm":300,"min_h_mm":40,"max_h_mm":250,"default_w_mm":150,"default_h_mm":100},"materials":[{"key":"acrylic","label":"Clear acrylic","multiplier":1},{"key":"brass","label":"Brushed brass","multiplier":1.8},{"key":"walnut","label":"Walnut wood","multiplier":1.5}],"orientations":["landscape","portrait"],"qty":{"min":1,"max":500},"pricing":{"base_pence":900,"per_cm2_pence":1.1,"min_order_pence":1500,"discount_tiers":[{"min_qty":10,"percent":8},{"min_qty":50,"percent":16},{"min_qty":150,"percent":24}],"vat_rate":0.2}}'::jsonb
from divisions where slug = 'trophies';

insert into templates (product_id, name, bleed_mm, dpi, placeholders)
select id, 'Engraved plaque', 2, 300, '[{"key":"title","x":8,"y":10,"w":134,"h":25,"default_text":"CHAMPION","fit":{"shrink_to_fit":true,"tracking":2,"min_font":8,"max_font":60}},{"key":"winner","x":8,"y":40,"w":134,"h":30,"default_text":"Winner Name","fit":{"shrink_to_fit":true,"tracking":1,"min_font":6,"max_font":40}},{"key":"year","x":8,"y":76,"w":134,"h":14,"default_text":"2026","fit":{"shrink_to_fit":true,"tracking":1,"min_font":6,"max_font":24}}]'::jsonb
from products where slug = 'engraved-trophy';

insert into products (division_id, slug, name, description, supports_csv_merge, config)
select id, 'laser-cut-sign', 'Laser-cut Shape', 'Precision laser-cut signs, tags and shapes in your choice of material.', false, '{"sizing":{"min_w_mm":20,"max_w_mm":600,"min_h_mm":20,"max_h_mm":600,"default_w_mm":100,"default_h_mm":100},"materials":[{"key":"acrylic","label":"Coloured acrylic 3mm","multiplier":1},{"key":"birch","label":"Birch plywood 3mm","multiplier":0.9},{"key":"mdf","label":"MDF 3mm","multiplier":0.7}],"orientations":["landscape","portrait"],"qty":{"min":1,"max":5000},"pricing":{"base_pence":250,"per_cm2_pence":0.9,"min_order_pence":1000,"discount_tiers":[{"min_qty":25,"percent":8},{"min_qty":100,"percent":15},{"min_qty":500,"percent":25}],"vat_rate":0.2}}'::jsonb
from divisions where slug = 'laser-cut';

insert into templates (product_id, name, bleed_mm, dpi, placeholders)
select id, 'Laser-cut shape', 1, 300, '[{"key":"label","x":5,"y":35,"w":90,"h":30,"default_text":"Your text","fit":{"shrink_to_fit":true,"tracking":1,"min_font":6,"max_font":60}}]'::jsonb
from products where slug = 'laser-cut-sign';

-- Gallery: sample work rendered by the platform's own print engine (scripts/make-gallery.ts).
-- Replace with photos of real jobs whenever you have them.
insert into gallery_items (division_id, title, image_url, sort_order)
select d.id, v.title, v.url, v.ord from divisions d join (values
  ('labels-stickers', 'Fresh-baked label sticker', '/gallery/labels-stickers-1.png', 0),
  ('labels-stickers', 'Name-tag sticker', '/gallery/labels-stickers-2.png', 1),
  ('race-numbers', '10K race bib', '/gallery/race-numbers-1.png', 2),
  ('race-numbers', 'Event bib, dark', '/gallery/race-numbers-2.png', 3),
  ('mtb-boards', 'Trail number board', '/gallery/mtb-boards-1.png', 4),
  ('mtb-boards', 'Enduro number board', '/gallery/mtb-boards-2.png', 5),
  ('stamps', 'Approval stamp', '/gallery/stamps-1.png', 6),
  ('stamps', 'Signature stamp', '/gallery/stamps-2.png', 7),
  ('trophies', 'Engraved plaque', '/gallery/trophies-1.png', 8),
  ('trophies', 'Player of the year', '/gallery/trophies-2.png', 9),
  ('laser-cut', 'Welcome sign', '/gallery/laser-cut-1.png', 10),
  ('laser-cut', 'Open sign', '/gallery/laser-cut-2.png', 11)
) as v(slug, title, url, ord) on v.slug = d.slug;

-- Private storage buckets (access only via signed URLs from server routes)
insert into storage.buckets (id, name, public) values
  ('uploads', 'uploads', false),   -- customer artwork + CSVs
  ('proofs',  'proofs',  false),   -- proof previews
  ('print',   'print',   false)    -- production files (admin only)
on conflict (id) do nothing;

-- Promote an admin AFTER that person has signed up once:
--   update profiles set role = 'admin' where email = 'admin@example.com';
