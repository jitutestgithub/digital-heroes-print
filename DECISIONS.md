# DECISIONS.md

The PRD says: where it is silent, decide, document, defend. This is that log.

## Scope (2-day build)

| Area | Status | Notes |
|---|---|---|
| Auth, 3 roles, RLS | Built | Visitor / customer / admin. RLS is the security boundary, not the UI. |
| Catalogue: 6 divisions | Built | All six are live and configurable. |
| Full configurator: Labels & Stickers, Race Numbers | Built | Chosen because they exercise the two hardest features (area pricing, CSV merge). |
| MTB Boards, Stamps, Trophies, Laser-cut | Built | One parameter-driven product each (sizes, materials, volume tiers, template). Prices are illustrative placeholders, editable in the admin Products page. |
| Pricing + volume discounts | Built | Pure function shared by browser and server. |
| Designer | Built (simplified) | Print-area locked; text + image; one template per product. |
| Proof versioning + approval gate | Built | Gate enforced in DB trigger, not just UI. |
| Print files + CSV merge | Built | Server-side (pdf-lib). |
| Checkout | Stripe test mode | One-off payments only. |
| Admin pipeline / reports | Built | Basic reports: orders, revenue, per-division throughput. |
| Email notifications | Built (Resend) | Outbox table + delivery with retry; needs `RESEND_API_KEY`, otherwise rows queue unsent. |
| Xero | Data shape only | Orders store net/VAT/total in pence + invoice record; no API call. |
| Recurring billing | Not built | PRD explicitly forbids it. |

## Ambiguities and how I resolved them

1. **Currency / VAT.** PRD says "VAT-inclusive" with no rate. Assumed GBP, 20% VAT, prices stored VAT-inclusive; VAT portion = total − total/1.2. Rate lives in product config, so it is changeable per product.
2. **Money type.** Integer pence everywhere; no floats stored. Rounding happens once, on the line total, then unit price is derived from it (so unit × qty can differ from total by < 1p per order, total is authoritative).
3. **"Volume discount from e.g. 100 units".** Tiered, per product config: highest reached tier applies to the whole order (not marginal). 100→10%, 500→20%, 1000→30% for stickers.
4. **Never trust client price.** Checkout recomputes via the same `quote()` function server-side.
5. **Minimum order value.** Added a per-product floor (`min_order_pence`) so 1 tiny sticker isn't 2p. Flagged in the UI.
6. **Pipeline "Quote" stage.** Public instant calculator replaces quote forms (PRD §5). `quote` status exists for admin-created quotes; online orders start at `order`.
7. **When is a proof created?** Flow is configure → design → save → pay. Saving stores the design plus a rendered preview PNG. At order creation that preview becomes proof v1 and the order enters `proof`. Change request (note required) → order returns to `artwork`, staff upload v2 and v1 is marked `superseded`. (Revisions are staff-driven, not a customer re-edit loop — simpler to audit.) Designing before paying keeps the funnel short; nothing is produced until a proof is approved anyway.
7a. **Print-area lock, enforced twice.** Browser: drag is clamped and resize/rotate is refused (Konva `boundBoxFunc`). Server (`/api/designs`): every object's rotated bounding box is re-checked against the printable area, so a hand-crafted request cannot create unprintable artwork. Printable area = trim inset by 3 mm (shrinks on tiny products); bleed is background only.
7b. **Server re-measures text.** Client-reported text widths are ignored; the server measures with the same PDF fonts the print engine will embed (pdf-lib) and rejects text that doesn't fit its placeholder or breaks the template's min/max font rules. Fitting rules come from the template row, not the client.
7c. **Fonts.** Only Helvetica/Times/Courier (bold supported). They are PDF standard fonts with metrics identical to Arial/Times New Roman/Courier New, so editor, proof and print file agree. Cost: limited typography; custom font embedding is the first extension.
7d. **Images in the designer are PNG/JPG only.** SVG/PDF/AI go through the "upload finished artwork" path (stored as-is, content-sniffed, SVG with scripts rejected), because the server rasteriser for vector input is out of scope for 2 days.
7e. **Template scaling.** Templates are authored at the product's default size; for other sizes/orientations placeholder boxes scale proportionally.
7f. **Drafts.** The editor autosaves to localStorage, so a visitor can design, get sent to sign in, and return to the same work.
7g. **Price is server-owned.** `/api/checkout` recomputes the quote from the saved design + current product pricing; the browser sends only a design id. Stripe gets one VAT-inclusive line item (so discounts/min-order don't need Stripe-side logic). The *paid* amount is stored as authoritative on the order; a mismatch with today's quote is logged.
7h. **Exactly one order per payment.** `fulfillOrder` is idempotent (`stripe_session_id` UNIQUE) and is called from both the Stripe webhook (signature-verified on the raw body) and the success page, so orders appear instantly and still survive a missed webhook or retry.
7i. **Uploaded artwork** (PDF/SVG/AI) has no auto-rendered preview, so the order starts at `artwork` and staff create proof v1; designer orders start at `proof`.
7j. **Dev-only fake payment.** With no `STRIPE_SECRET_KEY` and `NODE_ENV != production`, checkout skips Stripe so the flow can be demoed locally. In production without keys it returns 503 — it cannot be switched on by accident.
8. **Who may approve?** Only the order's customer. Every action is appended to `proof_events` (actor, version, time). Approved versions are immutable.
9. **Approval gate.** A DB trigger rejects inserting print files unless an approved proof exists; the admin UI shows a "ready for production" flag from the same rule.
10. **What customers can download.** Invoices, proof previews, their own uploads. Never print/production files (PRD §10 note) — enforced by RLS on `order_files.kind`.
11. **Print file spec.** Resolution and bleed come from the product's template row (seed: 300 DPI; 3 mm bib / 2 mm sticker). PDF is vector with MediaBox = trim + bleed and TrimBox/BleedBox set, so a RIP can find the trim; PNG is rasterised at the template DPI with a pHYs chunk declaring it. Naming: `OrderID_ProductType_Date_Output` (e.g. `1042_race-number_20260314_merged.pdf`, date = order date so regeneration keeps names stable), grouped in `orders/{OrderID}/` in the private `print` bucket.
11a. **One layout, two renderers.** PDF (pdf-lib standard fonts) and PNG (@napi-rs/canvas) draw from the same coordinates and the same pdf-lib text metrics; the PNG uses bundled Arimo/Tinos/Cousine (metric-identical to Helvetica/Times/Courier). A test asserts canvas-vs-PDF text widths agree within 1.2% and I checked a rendered bib visually in both formats (position, rotation, baseline).
11b. **Generation trigger.** Automatic after approval (`after()` — response is not blocked) plus an admin "regenerate" endpoint. Auto-generation failing never un-approves anything; it is logged and retryable. Customers never receive these files (RLS on `order_files.kind`).
11c. **Uploaded finished artwork** is not re-rendered: staff use the customer's original as the production file (the engine says so instead of faking output).
12. **CSV merge.** First row is the header; headers match template placeholder keys case-insensitively. Output per order: `rows.zip` (one PDF per row), `merged.pdf` (one page per row — what a printer will actually load), `manifest.csv` (row → file), and `sample.png`. Values shrink-to-fit inside their placeholder per the template min/max font + tracking. Every row is validated when the customer UPLOADS the CSV (and again at generation); problems come back with spreadsheet line numbers and nothing is generated — rows are never silently skipped. Limits: 1 MB, **1,000 rows** (synchronous serverless budget; larger runs would need a queue — noted as future work), 40 chars/value, characters limited to what the print fonts can encode. A CSV is required before a CSV-product proof can be approved; reorders (already approved) may add one until files are generated.
13. **Admin creation.** Signup can only ever create `customer` (DB trigger). Admins are promoted by SQL — no UI path to self-escalate.
14. **Reorder.** Reuses the saved design and re-prices at the *current* price (shown on checkout). If the earlier order had an approved proof, the new order copies that proof as an approved v1 (audit note: "Reorder: artwork already approved on order #N") and goes straight to production — that is the one-click value. Ownership of the source order is re-verified server-side.
14a. **Proof decisions are atomic.** Only the latest version can be decided, only while `pending`; the status change is a conditional update so double-clicks/races cannot approve twice. Approving moves the order to `production` and marks the design `is_saved`.
14b. **Invoices** are generated on demand as PDF (no stored copy to go stale), access via RLS; `toXeroInvoice()` provides the Xero ACCREC payload shape for the later integration.
15. **Scalability hooks.** `organisation_id` on profiles/orders for future corporate accounts; divisions/products/templates are data, not code; API logic in `src/lib` and route handlers so a mobile app can reuse it.

16. **Admin rules.** Staff can advance `quote→order→artwork` and `production→completed`, and pull a `proof` back to `artwork`. They cannot move an order to `production` or approve on a customer's behalf; only the customer's approval does that (and `proof` status only comes from uploading a proof). Rules live in `ADMIN_TRANSITIONS` (src/lib/status.ts) and are unit-tested.
17. **Archive.** Only `completed` orders can be archived (PRD §11.06). Archived jobs stay searchable via the "Archive" filter.
18. **Reports count paid orders only**, so unpaid quotes never inflate revenue. Xero export is a net-of-VAT sales-invoice CSV (`UnitAmount` = net per unit, "20% (VAT on Income)"); cells starting with = + - @ are defused against CSV formula injection.
19. **Role changes.** Admins can't change their own role and the last admin can't be demoted.
20. **Email.** Every event is written to the `notifications` outbox first, then sent. A send failure or missing key never blocks an order; each new event retries older unsent ones. Stack choice: Resend over plain `fetch`, so no extra dependency.
21. **Placeholder catalogue prices** for MTB boards, stamps, trophies and laser-cut are my assumptions (the PRD gives none); they are config, not code.
22. **After a change request, staff-made proofs need a manual production file.** A staff-uploaded proof v2 is an image, so it carries no editable design data and the print engine can't re-render it. Auto-generation is skipped with a clear message and staff upload the production PDF from the order page (the order shows "Files ready" once they do). Proofs created from the customer's own designer output (v1, reorders) are rendered automatically. A natural next step is an admin re-edit tool that writes a new canvas.
23. **Admin template editor.** Products page edits pricing AND each product's template (bleed, DPI, placeholder boxes and fitting rules: shrink-to-fit, tracking, min/max font). Validated server-side (`validateTemplate`, unit-tested): keys are lowercase because they are matched to CSV headers, boxes must sit inside the print area, max font ≥ min font. Edits apply to new orders only; existing proofs and print files are never rewritten.
24. **Gallery images are engine-rendered samples**, not photos of customer jobs (I have none). `scripts/make-gallery.ts` renders them with the same print engine that makes production files, so they are honest examples of its output. Swap in real photos by editing `gallery_items`.
25. **Edge cases.** Custom 404, route error boundary (with retry) and a loading skeleton, so a failure never shows a blank page. Baseline security headers (HSTS, nosniff, frame-deny, referrer, permissions policy) on every response.
26. **Email delivery rules.** The outbox only retries events from the last 24 hours and never attempts reserved domains (`example.com/.org/.net`), because providers reject them (HTTP 422). This stops old demo rows being re-sent and rate-limited on every new event. Provider rejections are logged with status and reason.
27. **Payment confirmation has two paths.** Fulfilment runs from both the Stripe webhook and the success page, using the same idempotent `fulfillOrder` (UNIQUE `stripe_session_id`), so a late webhook, or a customer who closes the tab after paying, still ends with exactly one order.
28. **Performance and region.** Public catalogue pages are prerendered (ISR, 60 s) and served from the CDN; the header resolves auth in the browser so those pages stay static. Pages that need the user (account, checkout, admin) run as server functions pinned to `syd1` in `vercel.json`, the same region as the Supabase project (ap-southeast-2), so the several queries each page makes stay on a local network instead of crossing oceans.

## Known limitations (honest list)

- Designer is a focused editor, not a full Canva-class tool: text, images, rectangles and circles, undo/redo, duplicate, layer order, centre and rotate. Fonts are limited to the three that map 1:1 onto PDF standard fonts so print files match the screen exactly.
- Only one template per product in the seed.
- Email is best-effort and wired to Resend. With the shared test sender (`onboarding@resend.dev`) it only reaches the Resend account owner's address, and the demo accounts (`@example.com`) are skipped on purpose. Verifying a sending domain removes this limit.
- Verified end-to-end against a live Supabase project and the live Vercel deployment: signup/login, design, Stripe hosted checkout (test mode) with the webhook creating the order and proof v1, proof change request and v2, CSV merge, approval, print files, admin pipeline, role isolation, security headers.
- Stripe runs in test mode (card 4242 4242 4242 4242); no real money moves.
