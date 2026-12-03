import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { buildInvoicePdf, toXeroInvoice, type InvoiceData } from "../src/lib/invoice.ts";
import { PDFDocument } from "pdf-lib";

const d: InvoiceData = {
  order_number: 1042, created_at: "2026-03-14T10:00:00Z", customer_name: "Asha Rao (Ünïcode → test)",
  customer_email: "asha@example.com", product_name: "Race Number Bib",
  description: "180 x 140 mm, Tyvek (tear-proof)", quantity: 250, unit_price_pence: 29, discount_percent: 10,
  total_pence: 7200, vat_pence: 1200, vat_rate: 0.2, currency: "GBP", paid: true,
};

const bytes = await buildInvoicePdf(d);
assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-");           // real PDF
const parsed = await PDFDocument.load(bytes);
assert.equal(parsed.getPageCount(), 1);                                        // loads back, 1 page
assert.ok(bytes.length > 1000);
if (process.argv[2]) writeFileSync(process.argv[2], bytes);                   // optional: dump for eyeballing

// non-WinAnsi characters must not crash generation
await buildInvoicePdf({ ...d, customer_name: "名前 😀", paid: false });

const x = toXeroInvoice(d);
assert.equal(x.Type, "ACCREC");
assert.equal(x.InvoiceNumber, "INV-1042");
assert.equal(x.Total, 72);
assert.equal(x.TotalTax, 12);
assert.equal(x.SubTotal, 60);                                                   // net + tax = total
assert.equal(+(x.SubTotal + x.TotalTax).toFixed(2), x.Total);
assert.equal(x.LineAmountTypes, "Inclusive");
console.log("invoice: all tests passed");
