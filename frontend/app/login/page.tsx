"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo, Shield, Spinner } from "@/components/icons";
import { api, ApiError } from "@/lib/api";

const field =
  "w-full rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/auth/me").then(() => router.replace("/chat")).catch(() => {});
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api(`/auth/${mode}`, { method: "POST", json: { email, password } });
      router.replace("/chat");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the server. Is the API running?");
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f6f7fb] p-6">
      <div className="pointer-events-none absolute -left-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-indigo-300/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 -right-32 h-[32rem] w-[32rem] rounded-full bg-violet-300/40 blur-3xl" />

      <div className="relative w-full max-w-[26rem]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo width={48} height={48} className="drop-shadow-md" />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">DocChat</h1>
          <p className="mt-1 text-sm text-slate-500">Answers you can verify, from documents only you can see.</p>
        </div>

        <form onSubmit={submit} className="space-y-5 rounded-3xl border border-white bg-white/70 p-7 shadow-xl shadow-indigo-900/5 backdrop-blur">
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-medium" role="tablist">
            {(["login", "signup"] as const).map((m) => (
              <button
                key={m} type="button" role="tab" aria-selected={mode === m}
                onClick={() => { setMode(m); setError(null); }}
                className={`rounded-lg py-2 transition ${mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                {m === "login" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Email
            <input type="email" required autoComplete="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} className={`mt-1.5 ${field}`} />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              type="password" required minLength={10} maxLength={72} placeholder={mode === "signup" ? "At least 10 characters" : "Your password"}
              value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"} className={`mt-1.5 ${field}`}
            />
          </label>

          {error && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>}

          <button
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-brand-500 to-brand-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
          >
            {busy && <Spinner />} {mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-500">
          {["Cited answers", "Private to you", "Delete means gone"].map((t) => (
            <li key={t} className="flex items-center gap-1.5"><Shield width={14} height={14} className="text-brand-500" /> {t}</li>
          ))}
        </ul>
      </div>
    </main>
  );
}
