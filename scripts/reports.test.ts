import assert from "node:assert/strict";
import { summarise, type ReportRow } from "../src/lib/reports.ts";

const now = new Date("2026-03-31T12:00:00Z");
const row = (over: Partial<ReportRow>): ReportRow => ({
  status: "production", total_pence: 12000, vat_pence: 2000, quantity: 100,
  created_at: "2026-03-20T10:00:00Z", paid: true, division: "Race & Event Numbers", ...over,
});

let s = summarise([], now);
assert.equal(s.orders, 0);
assert.equal(s.avgOrder, 0, "no division by zero");
assert.deepEqual(s.byDivision, []);

s = summarise([
  row({}),
  row({ total_pence: 6000, vat_pence: 1000, quantity: 50, division: "Labels & Stickers", status: "completed" }),
  row({ total_pence: 6000, vat_pence: 1000, quantity: 25, division: "Labels & Stickers", created_at: "2026-01-02T00:00:00Z", status: "completed" }),
  row({ total_pence: 99999, vat_pence: 9999, paid: false, status: "quote" }), // unpaid: ignored everywhere
], now);

assert.equal(s.orders, 3, "unpaid quotes are not orders");
assert.equal(s.revenue, 24000);
assert.equal(s.net, 24000 - 4000, "net = gross - VAT");
assert.equal(s.avgOrder, 8000);
assert.equal(s.last30.orders, 2, "only the last 30 days");
assert.equal(s.last30.revenue, 18000);
assert.deepEqual(s.byStatus, { production: 1, completed: 2 });
assert.equal(s.byDivision[0].name, "Race & Event Numbers");        // sorted by revenue desc
assert.equal(s.byDivision[1].units, 75);                           // units summed per division
assert.equal(s.byDivision[1].orders, 2);

// the 30-day boundary is inclusive
s = summarise([row({ created_at: "2026-03-01T12:00:00Z" })], now);
assert.equal(s.last30.orders, 1);

console.log("reports: all tests passed");
