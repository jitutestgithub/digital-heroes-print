import assert from "node:assert/strict";
import { renderEmail, deliverPending, notify, type NotifyKind } from "../src/lib/email.ts";

const ctx = { orderNumber: 1042, name: "Asha <script>", siteUrl: "https://shop.example/", orderId: "abc-123" };

// every kind renders, mentions the order number, and links to the order page (no double slash)
for (const k of ["order_confirmed", "proof_ready", "proof_approved", "changes_requested", "order_completed"] as NotifyKind[]) {
  const m = renderEmail(k, ctx);
  assert.match(m.subject, /1042/);
  assert.ok(m.text.includes("https://shop.example/account/orders/abc-123"), k);
  assert.ok(!m.html.includes("<script>"), "user-supplied name must be HTML-escaped");
  assert.ok(m.html.includes("&lt;script&gt;"));
}

// without an API key nothing is sent and nothing throws (the outbox just keeps the rows)
delete process.env.RESEND_API_KEY;
const inserted: unknown[] = [];
const fake = { from: () => ({ insert: async (r: unknown) => { inserted.push(r); return {}; } }) };
assert.equal(await deliverPending(fake), 0);
await notify(fake, { userId: "u", orderId: "o", kind: "proof_ready" });
assert.equal(inserted.length, 1, "event is always recorded in the outbox");

// with a key: sends once, marks sent, and a provider failure leaves the row unsent
process.env.RESEND_API_KEY = "test";
const realFetch = globalThis.fetch;
let calls = 0, ok = true;
globalThis.fetch = (async () => { calls++; return new Response("{}", { status: ok ? 200 : 500 }); }) as typeof fetch;
const updates: unknown[] = [];
const rows = [{ id: 1, kind: "proof_ready", order_id: "o1", profiles: { email: "a@b.co", full_name: "A" }, orders: { order_number: 7 } }];
const svc = {
  from: () => {
    const q: Record<string, unknown> = {
      select: () => q, is: () => q, gte: () => q, order: () => q, limit: async () => ({ data: rows }),
      update: (v: unknown) => { updates.push(v); return { eq: () => ({ is: async () => ({}) }) }; },
    };
    return q;
  },
};
assert.equal(await deliverPending(svc), 1);
assert.equal(calls, 1); assert.equal(updates.length, 1);
ok = false; updates.length = 0;
assert.equal(await deliverPending(svc), 0, "failed send is not counted");
assert.equal(updates.length, 0, "failed send is not marked sent");
// reserved domains (e.g. demo accounts on example.com) are never sent to the provider
calls = 0; ok = true;
rows[0].profiles.email = "demo@example.com";
assert.equal(await deliverPending(svc), 0);
assert.equal(calls, 0, "no provider call for example.com");
globalThis.fetch = realFetch;

console.log("email: all tests passed");
