import assert from "node:assert/strict";
import { canAdminTransition, productionFlag, PIPELINE } from "../src/lib/status.ts";
import { csvCell, summarize, toXeroCsv, type ReportOrder } from "../src/lib/reports.ts";

// ---- pipeline rules ---------------------------------------------------------------
assert.equal(canAdminTransition("order", "artwork"), true);
assert.equal(canAdminTransition("production", "completed"), true);
assert.equal(canAdminTransition("proof", "artwork"), true, "can pull a proof back");
// staff must NOT be able to approve on the customer's behalf or skip the proof
assert.equal(canAdminTransition("proof", "production"), false);
assert.equal(canAdminTransition("artwork", "production"), false);
assert.equal(canAdminTransition("artwork", "proof"), false, "proof status only via proof upload");
assert.equal(canAdminTransition("order", "completed"), false);
assert.equal(canAdminTransition("completed", "order"), false);
for (const s of PIPELINE) assert.equal(canAdminTransition(s, s), false, "no self-transition");

// ---- ready-for-production flag ------------------------------------------------------
const f = (o: Partial<Parameters<typeof productionFlag>[0]>) =>
  productionFlag({ hasApprovedProof: false, hasPrintFiles: false, needsCsv: false, isUpload: false, ...o });
assert.equal(f({}).tone, "locked");
assert.equal(f({ hasApprovedProof: true }).label, "Unlocked");
assert.equal(f({ hasApprovedProof: true, needsCsv: true }).label, "Needs CSV");
assert.equal(f({ hasApprovedProof: true, hasPrintFiles: true }).label, "Files ready");
assert.equal(f({ hasApprovedProof: true, isUpload: true }).label, "Use customer file");
assert.equal(f({ needsCsv: true }).tone, "locked", "unapproved stays locked even if CSV missing");

// ---- report totals ------------------------------------------------------------------
const o = (p: Partial<ReportOrder>): ReportOrder => ({
  status: "production", total_pence: 7200, vat_pence: 1200, quantity: 250, paid_at: "2026-03-01", division: "race-numbers", ...p,
});
const s = summarize([
  o({}),
  o({ total_pence: 1000, vat_pence: 167, quantity: 10, division: "labels-stickers", status: "completed" }),
  o({ paid_at: null, status: "quote", total_pence: 99999 }),             // unpaid: never counted as revenue
]);
assert.equal(s.orders, 3);
assert.equal(s.paidOrders, 2);
assert.equal(s.revenue_pence, 8200);
assert.equal(s.vat_pence, 1367);
assert.equal(s.net_pence + s.vat_pence, s.revenue_pence);
assert.equal(s.avg_order_pence, 4100);
assert.equal(s.units, 260, "units count paid orders only");
assert.deepEqual([s.byStatus.production, s.byStatus.completed, s.byStatus.quote], [1, 1, 1]);
assert.equal(s.byDivision[0].division, "race-numbers", "sorted by revenue");
assert.equal(s.byDivision[0].revenue_pence, 7200);
assert.equal(summarize([]).avg_order_pence, 0, "no divide-by-zero");

// ---- CSV safety ----------------------------------------------------------------------
assert.equal(csvCell("plain"), "plain");
assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
assert.equal(csvCell("=HYPERLINK(\"http://evil\")").startsWith("\"'="), true, "formula injection neutralised");
assert.equal(csvCell("+1"), "'+1");
assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
assert.equal(csvCell(-5), "-5", "real negative numbers stay numeric");

const csv = toXeroCsv([{
  order_number: 1042, customer_name: "=cmd|' /C calc'!A0", customer_email: "a@b.co", created_at: "2026-03-14T10:00:00Z",
  product_name: "Race Number Bib", description: "180 x 140 mm, Tyvek", quantity: 250,
  total_pence: 7200, vat_pence: 1200, vat_rate: 0.2, currency: "GBP",
}]);
const [head, row] = csv.trim().split("\r\n");
assert.ok(head.startsWith("*ContactName,EmailAddress,*InvoiceNumber"));
assert.ok(row.includes("INV-1042"));
assert.ok(row.includes("0.2400"), "unit amount is NET per unit: 6000p / 250 = 24p");
assert.ok(row.includes("20% (VAT on Income)"));
assert.ok(!row.startsWith("=") && row.startsWith("'="), "malicious name is defanged");

console.log("admin logic: all tests passed");
