import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type InvoiceData = {
  order_number: number;
  created_at: string;           // ISO
  customer_name: string;
  customer_email: string;
  product_name: string;
  description: string;          // "180×140 mm, Tyvek, 100% …"
  quantity: number;
  unit_price_pence: number;     // VAT-inclusive
  discount_percent: number;
  total_pence: number;          // VAT-inclusive
  vat_pence: number;
  vat_rate: number;
  currency: string;
  paid: boolean;
};

const money = (p: number, c = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: c }).format(p / 100);

/** Standard-font PDFs only support WinAnsi — strip anything else so generation never throws. */
const safe = (s: string) => s.replace(/[^\x20-\x7E -ÿ£€]/g, "?");

export async function buildInvoicePdf(d: InvoiceData): Promise<Uint8Array> {
  const seller = process.env.SELLER_NAME || "Digital Heroes Print";
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.09, 0.06), muted = rgb(0.36, 0.39, 0.35), accent = rgb(0.18, 0.49, 0.31);

  const text = (t: string, x: number, y: number, size = 10, f = reg, color = ink) =>
    page.drawText(safe(t), { x, y, size, font: f, color });
  const right = (t: string, xr: number, y: number, size = 10, f = reg) =>
    page.drawText(safe(t), { x: xr - f.widthOfTextAtSize(safe(t), size), y, size, font: f, color: ink });

  text(seller, 50, 780, 20, bold);
  text(d.paid ? "TAX INVOICE / RECEIPT" : "PRO-FORMA INVOICE", 50, 760, 9, reg, accent);
  right(`Invoice INV-${d.order_number}`, 545, 780, 12, bold);
  right(`Date: ${new Date(d.created_at).toLocaleDateString("en-GB")}`, 545, 764, 10);
  right(`Status: ${d.paid ? "PAID" : "UNPAID"}`, 545, 750, 10, bold);

  text("BILL TO", 50, 700, 8, reg, muted);
  text(d.customer_name || d.customer_email, 50, 686, 11, bold);
  if (d.customer_name) text(d.customer_email, 50, 672, 10, reg, muted);

  // table header
  page.drawLine({ start: { x: 50, y: 630 }, end: { x: 545, y: 630 }, thickness: 1, color: ink });
  text("ITEM", 50, 615, 8, reg, muted);
  right("QTY", 360, 615, 8); right("UNIT (inc. VAT)", 450, 615, 8); right("TOTAL", 545, 615, 8);
  page.drawLine({ start: { x: 50, y: 608 }, end: { x: 545, y: 608 }, thickness: 0.5, color: muted });

  text(d.product_name, 50, 590, 11, bold);
  text(d.description, 50, 576, 9, reg, muted);
  right(d.quantity.toLocaleString("en-GB"), 360, 590);
  right(money(d.unit_price_pence, d.currency), 450, 590);
  right(money(d.total_pence, d.currency), 545, 590);
  if (d.discount_percent > 0) text(`Includes ${d.discount_percent}% volume discount`, 50, 562, 9, reg, accent);

  // totals: VAT-inclusive pricing, so net = total - VAT
  const net = d.total_pence - d.vat_pence;
  page.drawLine({ start: { x: 330, y: 520 }, end: { x: 545, y: 520 }, thickness: 0.5, color: muted });
  text("Net", 330, 504); right(money(net, d.currency), 545, 504);
  text(`VAT (${Math.round(d.vat_rate * 100)}%)`, 330, 488); right(money(d.vat_pence, d.currency), 545, 488);
  page.drawLine({ start: { x: 330, y: 478 }, end: { x: 545, y: 478 }, thickness: 1, color: ink });
  text("Total", 330, 460, 12, bold); right(money(d.total_pence, d.currency), 545, 460, 12, bold);

  text("Thank you for your order.", 50, 90, 9, reg, muted);
  return doc.save();
}

/**
 * "Xero-ready data shape" (PRD §5): the order mapped onto a Xero ACCREC invoice payload.
 * No API call is made — this is the record a future integration would POST as-is.
 */
export function toXeroInvoice(d: InvoiceData) {
  const net = d.total_pence - d.vat_pence;
  return {
    Type: "ACCREC",
    InvoiceNumber: `INV-${d.order_number}`,
    Reference: `Order ${d.order_number}`,
    Date: d.created_at.slice(0, 10),
    CurrencyCode: d.currency,
    LineAmountTypes: "Inclusive",
    Status: d.paid ? "PAID" : "AUTHORISED",
    Contact: { Name: d.customer_name || d.customer_email, EmailAddress: d.customer_email },
    LineItems: [{
      Description: `${d.product_name} — ${d.description}`,
      Quantity: d.quantity,
      UnitAmount: +(d.total_pence / d.quantity / 100).toFixed(4),
      TaxType: "OUTPUT2",              // UK 20% VAT on income
      TaxAmount: +(d.vat_pence / 100).toFixed(2),
      LineAmount: +(d.total_pence / 100).toFixed(2),
    }],
    SubTotal: +(net / 100).toFixed(2),
    TotalTax: +(d.vat_pence / 100).toFixed(2),
    Total: +(d.total_pence / 100).toFixed(2),
  };
}
