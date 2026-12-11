"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo, Shield, Spinner } from "@/components/icons";
import { api, ApiError } from "@/lib/api";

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
    <main className="min-h-screen grid lg:grid-cols-2">
      <section className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-brand-700 via-brand-600 to-indigo-500 text-white p-12">
        <div className="flex items-center gap-3 text-lg font-semibold"><Logo /> DocChat</div>
        <div className="max-w-md space-y-6">
          <h1 className="text-4xl font-semibold leading-tight">Answers you can check, from documents only you can see.</h1>
          <ul className="space-y-3 text-indigo-100">
            <li className="flex gap-3"><Shield className="mt-0.5 shrink-0" /> Every claim links to the exact passage, page and document version.</li>
            <li className="flex gap-3"><Shield className="mt-0.5 shrink-0" /> If your documents do not contain the answer, you are told so.</li>
            <li className="flex gap-3"><Shield className="mt-0.5 shrink-0" /> Your files are private to your account, and deleting means gone.</li>
          </ul>
        </div>
        <p className="text-sm text-indigo-200">PDF, DOCX, TXT, Markdown and CSV, including long documents with tables.</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div className="lg:hidden flex items-center gap-3 text-lg font-semibold"><Logo /> DocChat</div>
          <div>
            <h2 className="text-2xl font-semibold">{mode === "login" ? "Welcome back" : "Create your account"}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {mode === "login" ? "Sign in to your documents." : "Upload documents and start asking questions."}
            </p>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Email
            <input
              type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              type="password" required minLength={10} maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
            {mode === "signup" && <span className="mt-1 block text-xs font-normal text-slate-500">At least 10 characters.</span>}
          </label>

          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          <button
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
          >
            {busy && <Spinner />} {mode === "login" ? "Sign in" : "Create account"}
          </button>

          <p className="text-center text-sm text-slate-500">
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(null); }}>
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </form>
      </section>
    </main>
  );
}
