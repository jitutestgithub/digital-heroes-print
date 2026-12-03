"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

function AuthForm() {
  const router = useRouter();
  const next = useSearchParams().get("next") ?? "/account";
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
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

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <h1 className="font-display text-3xl font-bold">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
      <p className="mt-2 text-sm text-muted">Order history, saved designs and one-click reorder.</p>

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
        <Field label="Password" type="password" value={password} onChange={setPassword}
          autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8} />
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        {info && <p className="text-sm text-accent" role="status">{info}</p>}
        <button
          disabled={busy || !configured}
          className="w-full rounded-full bg-accent px-5 py-3 font-medium text-white transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Sign up"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(null); setInfo(null); }}
        className="mt-5 text-sm text-muted underline hover:text-accent"
      >
        {mode === "login" ? "New here? Create an account" : "Already registered? Sign in"}
      </button>
    </div>
  );
}

function Field(p: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; autoComplete?: string; required?: boolean; minLength?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block font-mono text-xs tracking-widest text-muted">{p.label.toUpperCase()}</span>
      <input
        type={p.type ?? "text"} value={p.value} required={p.required} minLength={p.minLength}
        autoComplete={p.autoComplete} onChange={(e) => p.onChange(e.target.value)}
        className="w-full rounded-lg border border-line bg-card px-3 py-2 outline-none focus:border-accent"
      />
    </label>
  );
}

export default function LoginPage() {
  // useSearchParams requires a Suspense boundary for static rendering
  return <Suspense><AuthForm /></Suspense>;
}
