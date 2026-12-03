"use client";

import { Suspense, useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import WorkArt from "@/components/WorkArt";

const PERKS = [
  { t: "Instant pricing", d: "Live totals with volume discounts and UK VAT included." },
  { t: "Proofs you approve", d: "Every revision is versioned. Nothing prints until you sign off." },
  { t: "One-click reorder", d: "Approved artwork is saved, so repeat jobs take seconds." },
];

function AuthForm() {
  const router = useRouter();
  const next = useSearchParams().get("next") ?? "/account";
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setInfo(null); setBusy(true);
    try {
      const sb = createClient();
      if (mode === "signup") {
        const { data, error } = await sb.auth.signUp({
          email, password, options: { data: { full_name: fullName } },
        });
        if (error) throw error;
        // With email confirmation ON there is no session yet.
        if (!data.session) { setInfo("Check your inbox to confirm your email, then sign in."); return; }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      router.push(next.startsWith("/") ? next : "/account"); // block open-redirects
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const switchTo = (m: "login" | "signup") => { setMode(m); setError(null); setInfo(null); };
  const tab = (on: boolean) =>
    `flex-1 rounded-full px-4 py-2 text-sm font-medium transition ${on ? "bg-card shadow-sm" : "text-muted hover:text-ink"}`;

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:py-16 lg:grid-cols-[1fr_1.05fr] lg:items-center">
      {/* brand panel (desktop): what an account gives you */}
      <aside className="relative hidden overflow-hidden rounded-3xl bg-ink p-8 text-paper lg:block">
        <div aria-hidden className="bg-grid pointer-events-none absolute inset-0 opacity-20" />
        <div className="relative">
          <p className="font-mono text-xs tracking-widest text-warm">YOUR PRINT HQ</p>
          <h2 className="mt-3 text-balance font-display text-3xl font-bold leading-tight">
            Design it. Proof it. <span className="text-warm">Print it.</span>
          </h2>
          <WorkArt slug="race-numbers" className="mt-6 h-36 w-full rounded-xl bg-paper/5 p-3" />
          <ul className="mt-6 space-y-4">
            {PERKS.map((p) => (
              <li key={p.t} className="flex gap-3">
                <span aria-hidden className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] text-white">✓</span>
                <span><span className="block font-medium">{p.t}</span><span className="block text-sm text-paper/65">{p.d}</span></span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="mx-auto w-full max-w-md">
        <h1 className="font-display text-3xl font-bold sm:text-4xl">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="mt-2 text-sm text-muted">Order history, saved designs and one-click reorder.</p>

        <div role="tablist" aria-label="Sign in or sign up" className="mt-6 flex gap-1 rounded-full bg-paper2 p-1">
          <button role="tab" type="button" aria-selected={mode === "login"} onClick={() => switchTo("login")} className={tab(mode === "login")}>Sign in</button>
          <button role="tab" type="button" aria-selected={mode === "signup"} onClick={() => switchTo("signup")} className={tab(mode === "signup")}>Create account</button>
        </div>

        {!configured && (
          <p className="mt-4 rounded-lg bg-warm/15 p-3 text-sm" role="alert">
            Supabase isn’t connected yet — add the keys to <code>.env.local</code>.
          </p>
        )}

        <form onSubmit={submit} className="mt-6 space-y-4">
          {mode === "signup" && (
            <Field label="Full name" value={fullName} onChange={setFullName} autoComplete="name" />
          )}
          <Field label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" required />
          <Field label="Password" type={show ? "text" : "password"} value={password} onChange={setPassword}
            autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8}
            hint={mode === "signup" ? "At least 8 characters" : undefined}
            action={<button type="button" onClick={() => setShow((v) => !v)} className="font-mono text-[11px] tracking-widest text-muted transition hover:text-accent">{show ? "HIDE" : "SHOW"}</button>} />
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          {info && <p className="rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent" role="status">{info}</p>}
          <button
            disabled={busy || !configured}
            className="w-full rounded-full bg-accent px-5 py-3 font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-50 disabled:hover:translate-y-0"
          >
            {busy ? "Please wait…" : mode === "login" ? "Sign in →" : "Create account →"}
          </button>
        </form>

        {mode === "login" && (
          <div className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-dashed border-line px-4 py-3 text-sm">
            <span className="text-muted">Just reviewing the platform?</span>
            <button type="button" onClick={() => { setEmail("demo.customer@example.com"); setPassword("DemoPrint#2026"); }}
              className="shrink-0 rounded-full border border-line bg-card px-3 py-1 text-xs transition hover:border-accent hover:text-accent">
              Fill demo login
            </button>
          </div>
        )}
        <p className="mt-5 text-center font-mono text-[10px] tracking-widest text-muted">NO SUBSCRIPTIONS · PAY PER ORDER</p>
      </div>
    </div>
  );
}

function Field(p: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; autoComplete?: string; required?: boolean; minLength?: number; hint?: string; action?: React.ReactNode;
}) {
  const id = useId();
  // the optional action (e.g. SHOW/HIDE) sits OUTSIDE the <label>, so the label stays bound to the input
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor={id} className="font-mono text-xs tracking-widest text-muted">{p.label.toUpperCase()}</label>
        {p.action}
      </div>
      <input
        id={id} type={p.type ?? "text"} value={p.value} required={p.required} minLength={p.minLength}
        autoComplete={p.autoComplete} onChange={(e) => p.onChange(e.target.value)}
        className="w-full rounded-xl border border-line bg-card px-3.5 py-2.5 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
      />
      {p.hint && <span className="mt-1 block text-xs text-muted">{p.hint}</span>}
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams requires a Suspense boundary for static rendering
  return <Suspense><AuthForm /></Suspense>;
}
