/**
 * CSV variable-data merge (PRD §7): one artwork per CSV row.
 *
 * Rules (documented in DECISIONS.md):
 *  - first row is the header; headers match template placeholder keys, case-insensitively
 *  - every row is checked; rows that can't be rendered are REPORTED, never silently skipped
 *  - each value is shrink-to-fit inside its placeholder using the template's min/max font rules
 *  - hard caps keep a synchronous serverless run inside its time budget
 */
import Papa from "papaparse";
import { fitFontSize, type DesignObject, type TextObj } from "./designer.ts";
import type { Measure } from "./printengine.ts";

export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_ROWS = 1000;
export const MAX_VALUE_LEN = 40;

export type RowIssue = { row: number; message: string };

export type ParsedCsv = { headers: string[]; rows: Record<string, string>[]; issues: RowIssue[] };

export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^﻿/, ""); // Excel adds a BOM
  const res = Papa.parse<Record<string, string>>(clean, {
    header: true, skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const issues: RowIssue[] = res.errors
    // "TooFewFields/TooManyFields" are real data problems; delimiter guesses are noise
    .filter((e) => e.code !== "UndetectableDelimiter")
    .map((e) => ({ row: (e.row ?? 0) + 1, message: e.message }));
  return { headers: res.meta.fields ?? [], rows: res.data, issues };
}

export type MergePlan = {
  rows: { rowNo: number; label: string; objects: DesignObject[] }[];
  issues: RowIssue[];
  matched: string[];      // placeholder keys filled from the CSV
  unmatched: string[];    // CSV columns that match no placeholder (ignored)
  missing: string[];      // placeholders with no CSV column (keep the design's text)
};

/** Placeholder text objects of a design, keyed by placeholder name. */
export const placeholderKeys = (objects: DesignObject[]) =>
  objects.filter((o): o is TextObj => o.type === "text" && !!o.placeholder).map((o) => o.placeholder!);

export function planMerge(base: DesignObject[], csv: ParsedCsv, measure: Measure): MergePlan {
  const keys = placeholderKeys(base);
  const matched = keys.filter((k) => csv.headers.includes(k));
  const issues: RowIssue[] = [...csv.issues];
  const plan: MergePlan = {
    rows: [], issues,
    matched,
    unmatched: csv.headers.filter((h) => h && !keys.includes(h)),
    missing: keys.filter((k) => !csv.headers.includes(k)),
  };

  if (!keys.length) { issues.push({ row: 0, message: "This design has no variable fields to merge" }); return plan; }
  if (!matched.length) {
    issues.push({ row: 0, message: `No CSV column matches a design field. Expected column(s): ${keys.join(", ")}` });
    return plan;
  }
  if (!csv.rows.length) { issues.push({ row: 0, message: "The CSV has no data rows" }); return plan; }
  if (csv.rows.length > MAX_CSV_ROWS) {
    issues.push({ row: 0, message: `Too many rows (${csv.rows.length}); the limit is ${MAX_CSV_ROWS} per order` });
    return plan;
  }

  csv.rows.forEach((row, i) => {
    const rowNo = i + 2; // spreadsheet line number (header is line 1)
    const objects = base.map((o): DesignObject => {
      if (o.type !== "text" || !o.placeholder || !matched.includes(o.placeholder)) return o;
      const value = (row[o.placeholder] ?? "").trim();
      if (value.length > MAX_VALUE_LEN) {
        issues.push({ row: rowNo, message: `"${o.placeholder}" is longer than ${MAX_VALUE_LEN} characters` });
        return o;
      }
      try {
        const probe = { ...o, text: value };
        const { size_mm, fits } = fitFontSize({
          widthAt: (s) => measure(probe, value || " ", s),
          boxW: o.box_w ?? o.w, boxH: o.box_h ?? o.h, minPt: o.min_pt ?? 6, maxPt: o.max_pt ?? 200,
        });
        if (!fits) issues.push({ row: rowNo, message: `"${value}" doesn't fit in "${o.placeholder}" even at the smallest font` });
        const cy = o.y + o.h / 2; // keep the vertical centre when the size changes
        return { ...o, text: value, size_mm, h: size_mm, y: cy - size_mm / 2 };
      } catch {
        issues.push({ row: rowNo, message: `"${value}" has characters the print fonts can't render` });
        return o;
      }
    });
    const first = matched[0];
    plan.rows.push({ rowNo, label: (row[first] ?? "").trim(), objects });
  });
  return plan;
}

/** Filesystem-safe fragment for per-row file names. */
export const slug = (s: string) =>
  s.normalize("NFKD").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "row";

export function sampleCsv(keys: string[]): string {
  const demo: Record<string, string[]> = {
    number: ["101", "102", "103"], name: ["Asha Rao", "Ben Carter", "Chloe Nguyen"],
  };
  const lines = [keys.join(",")];
  for (let i = 0; i < 3; i++) lines.push(keys.map((k) => demo[k]?.[i] ?? `${k} ${i + 1}`).join(","));
  return lines.join("\n") + "\n";
}
