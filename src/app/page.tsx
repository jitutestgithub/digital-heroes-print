import Link from "next/link";
import { getDivisions, getProducts } from "@/lib/catalog";
import Reveal from "@/components/Reveal";
import HeroPreview from "@/components/HeroPreview";
import WorkArt from "@/components/WorkArt";

const STEPS = [
  { n: "01", t: "Configure", d: "Pick size, material and quantity. The price updates as you type, volume discounts included." },
  { n: "02", t: "Design", d: "Edit in the browser inside the print lines, or upload finished artwork." },
  { n: "03", t: "Approve", d: "Review a versioned proof. Nothing is printed until you approve it." },
  { n: "04", t: "Reorder", d: "Your approved artwork is saved. Re-place any job in one click." },
];

const TRUST = ["NO SUBSCRIPTIONS", "PAY PER ORDER", "PROOF BEFORE PRINT", "PRICES INCLUDE UK VAT"];
const MARQUEE = ["LABELS & STICKERS", "RACE & EVENT NUMBERS", "MTB BOARDS", "STAMPS", "TROPHIES", "LASER-CUT"];

const FEATURES = [
  { t: "Live pricing", d: "Every option changes the price on the spot. Bigger runs get cheaper per unit, and you see the saving before you commit.", tag: "VOLUME DISCOUNTS" },
  { t: "Design inside the lines", d: "The editor is locked to the product’s print area and safe zone, so text and logos can’t drift into the trim.", tag: "PRINT-AREA LOCKED" },
  { t: "Proofs you approve", d: "Each proof is versioned. Production files are only released after you sign one off, and that rule is enforced in the database.", tag: "APPROVAL GATE" },
  { t: "Variable data", d: "Upload a CSV of names and numbers and we merge it into one print-ready file per row.", tag: "CSV MERGE" },
];

const CSV_ROWS = [["name", "number"], ["Asha K.", "101"], ["Ravi P.", "102"], ["Mei L.", "103"]];
const FILE_NAMES = ["1042_RaceNumber_2026-03-20_101.pdf", "1042_RaceNumber_2026-03-20_102.pdf", "1042_RaceNumber_2026-03-20_103.pdf"];

// public catalogue page: prerendered and refreshed in the background at most once a minute
export const revalidate = 60;

export default async function Home() {
  const [divisions, products] = await Promise.all([getDivisions(), getProducts()]);

  return (
    <div>
      <div className="relative overflow-hidden">
        {/* blueprint grid, fades out away from the preview */}
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0" />
        <section className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-12 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <div>
            <p className="font-mono text-xs tracking-widest text-accent">SIX DIVISIONS · ONE PLATFORM</p>
            <h1 className="mt-3 text-balance font-display text-4xl font-bold leading-[1.05] sm:text-5xl lg:text-6xl">
              Print that’s <span className="text-accent">designed, proofed</span> and ready to run.
            </h1>
            <p className="mt-5 max-w-lg text-muted">
              Configure a product, see the price instantly, design inside the print lines, approve a proof and reorder in one click.
              Race numbers? Upload a CSV and get one print file per runner.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/products" className="rounded-full bg-accent px-6 py-3 font-medium text-white transition hover:-translate-y-0.5 hover:brightness-110">
                Start an order
              </Link>
              <Link href="/gallery" className="rounded-full border border-line bg-card px-6 py-3 font-medium transition hover:border-accent">
                See the work
              </Link>
            </div>
            <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[11px] tracking-wider text-muted">
              {TRUST.map((t) => (
                <li key={t} className="flex items-center gap-1.5"><span className="text-accent">✓</span>{t}</li>
              ))}
            </ul>
          </div>
          <div className="pb-6"><HeroPreview /></div>
        </section>
      </div>

      {/* what we print: slow marquee, pauses on hover (reduced-motion users get it static) */}
      <div className="overflow-hidden border-y border-line bg-paper2/60 py-3" aria-label="What we print">
        <div className="marquee flex w-max gap-10 whitespace-nowrap font-mono text-xs tracking-widest text-muted">
          {[...MARQUEE, ...MARQUEE].map((m, i) => (
            <span key={i} className="flex items-center gap-10">{m}<span aria-hidden className="text-accent">●</span></span>
          ))}
        </div>
      </div>

      <section className="mx-auto max-w-6xl px-4 pb-6 pt-14">
        <h2 className="font-display text-2xl font-semibold">Choose a division</h2>
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {divisions.map((d, i) => {
            const p = products.find((x) => x.division_slug === d.slug);
            const live = d.is_live && p;
            return (
              <Reveal key={d.slug} delay={i * 0.05}>
                <Link
                  href={live ? `/products/${p.slug}` : "/products"}
                  className={`group block rounded-xl border border-line bg-card p-4 transition ${
                    live ? "hover:-translate-y-1 hover:border-accent hover:shadow-lg" : "hover:border-warm"
                  }`}
                >
                  <div className="rounded-lg bg-paper2 p-3">
                    <WorkArt slug={d.slug} className={`tile-art mx-auto h-28 w-full `} />
                  </div>
                  <h3 className="mt-4 font-display text-xl font-semibold">{d.name}</h3>
                  <p className="mt-1 text-sm text-muted">{d.tagline}</p>
                  <span className={`mt-4 inline-block font-mono text-xs ${live ? "text-accent" : "text-muted"}`}>
                    {live ? "CONFIGURE →" : "COMING SOON"}
                  </span>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pt-14">
        <p className="font-mono text-xs tracking-widest text-accent">BUILT FOR REAL PRINT JOBS</p>
        <h2 className="mt-2 max-w-xl font-display text-2xl font-semibold sm:text-3xl">
          Everything a print shop does by email, done in the browser.
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {FEATURES.map((f, i) => (
            <Reveal key={f.t} delay={i * 0.06} className="h-full">
              <div className="h-full rounded-xl border border-line bg-card p-6 transition hover:-translate-y-0.5 hover:border-accent">
                <span className="rounded-full bg-accent/10 px-3 py-1 font-mono text-[10px] tracking-widest text-accent">{f.tag}</span>
                <h3 className="mt-4 font-display text-xl font-semibold">{f.t}</h3>
                <p className="mt-2 text-sm text-muted">{f.d}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* race-number showcase: the CSV → one file per runner story */}
      <section className="mx-auto mt-14 max-w-6xl px-4">
        <Reveal>
          <div className="grid items-center gap-8 rounded-2xl bg-ink p-6 text-paper sm:p-10 lg:grid-cols-2">
            <div>
              <p className="font-mono text-xs tracking-widest text-warm">RACE &amp; EVENT NUMBERS</p>
              <h2 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">500 runners. One spreadsheet. Zero retyping.</h2>
              <p className="mt-3 text-sm text-paper/70">
                Design a bib once, upload a CSV, and get a separate print file for every runner, named so your team can find it:
                OrderID_ProductType_Date_Output.
              </p>
              <Link href="/products" className="mt-6 inline-block rounded-full bg-warm px-6 py-3 text-sm font-medium text-ink transition hover:brightness-110">
                Order race numbers
              </Link>
            </div>
            <div className="grid gap-3 font-mono text-xs">
              <div className="overflow-hidden rounded-lg border border-paper/15">
                <p className="border-b border-paper/15 bg-paper/5 px-3 py-2 text-paper/60">runners.csv</p>
                <table className="w-full text-left">
                  <tbody className="divide-y divide-paper/10">
                    {CSV_ROWS.map((r, i) => (
                      <tr key={i} className={i === 0 ? "text-warm" : ""}>
                        <td className="px-3 py-1.5">{r[0]}</td><td className="px-3 py-1.5">{r[1]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p aria-hidden className="text-center text-paper/40">↓ merged into the design ↓</p>
              <ul className="space-y-1.5 rounded-lg border border-paper/15 bg-paper/5 p-3 text-paper/80">
                {FILE_NAMES.map((f) => <li key={f} className="truncate">{f}</li>)}
              </ul>
            </div>
          </div>
        </Reveal>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="font-display text-2xl font-semibold">How it works</h2>
        <ol className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.n}>
              <Reveal delay={i * 0.07} className="h-full">
                <div className="h-full rounded-xl border border-line p-5">
                  <p className="font-mono text-xs text-accent">{s.n}</p>
                  <h3 className="mt-2 font-display text-lg font-semibold">{s.t}</h3>
                  <p className="mt-1 text-sm text-muted">{s.d}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16">
        <Reveal>
          <div className="rounded-2xl border border-line bg-card px-6 py-10 text-center sm:py-14">
            <h2 className="mx-auto max-w-xl text-balance font-display text-2xl font-semibold sm:text-3xl">
              Ready when you are. Get a price in under a minute.
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">No account needed to configure and price a job.</p>
            <Link href="/products" className="mt-6 inline-block rounded-full bg-accent px-7 py-3 font-medium text-white transition hover:-translate-y-0.5 hover:brightness-110">
              Start an order
            </Link>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
