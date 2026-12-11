"use client";

import { useEffect, useRef, useState } from "react";
import type { DocumentInfo } from "@/lib/types";
import { ArrowUp, Docs, File, Mic, Plus, Stop, Upload, X } from "./icons";

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  sending: boolean;
  placeholder: string;
  scope: DocumentInfo[];
  onRemoveScope: (id: string) => void;
  onClearScope: () => void;
  onPickFiles: () => void;
  onOpenDocs: () => void;
  onError: (message: string) => void;
}

// The Web Speech API is not in the TypeScript DOM lib, and is vendor-prefixed in Chromium/Safari.
type SpeechRec = {
  continuous: boolean; interimResults: boolean; lang: string;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
const getSpeech = (): (new () => SpeechRec) | undefined =>
  typeof window === "undefined" ? undefined : (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;

export function Composer({ value, onChange, onSend, sending, placeholder, scope, onRemoveScope, onClearScope, onPickFiles, onOpenDocs, onError }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const rec = useRef<SpeechRec | null>(null);
  const base = useRef("");
  const [canSpeak, setCanSpeak] = useState(false);

  useEffect(() => setCanSpeak(Boolean(getSpeech())), []);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  useEffect(() => {
    if (!recording) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  useEffect(() => () => rec.current?.abort(), []);

  function startRecording() {
    const SR = getSpeech();
    if (!SR) return onError("Voice input is not supported in this browser. Try Chrome, Edge or Safari.");
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || "en-US";
    base.current = value.trim();
    r.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i]![0]!.transcript;
      onChange(base.current ? `${base.current} ${text.trim()}` : text.trim());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") onError("Microphone access was blocked. Allow it in your browser settings to dictate.");
      else if (e.error !== "no-speech" && e.error !== "aborted") onError("Voice input stopped unexpectedly.");
    };
    r.onend = () => setRecording(false);
    rec.current = r;
    setRecording(true);
    try { r.start(); } catch { setRecording(false); }
  }

  const stop = () => { rec.current?.stop(); setRecording(false); area.current?.focus(); };
  const cancel = () => { rec.current?.abort(); onChange(base.current); setRecording(false); };
  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className={`rounded-[28px] border bg-white p-2.5 shadow-[0_18px_44px_-26px_rgba(15,20,25,.35)] transition focus-within:border-brand-500/60 focus-within:ring-4 focus-within:ring-brand-100 ${recording ? "border-brand-500/60 ring-4 ring-brand-100" : "border-slate-200"}`}>
        {recording ? (
          <div className="flex min-h-[76px] items-center gap-3 px-1.5">
            <button onClick={cancel} aria-label="Cancel recording" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200 active:scale-95"><X /></button>
            <div className="flex h-11 min-w-0 flex-1 items-center justify-between overflow-hidden" aria-hidden>
              {Array.from({ length: 44 }, (_, i) => (
                <i key={i} className="wave-bar w-[3px] shrink-0 rounded-full bg-brand-600" style={{ animationDelay: `${(i * 83) % 900}ms`, animationDuration: `${800 + ((i * 131) % 500)}ms` }} />
              ))}
            </div>
            <time className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500">{mm}</time>
            <button onClick={stop} aria-label="Stop recording" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-white transition hover:bg-brand-600 active:scale-95"><Stop width={20} height={20} /></button>
          </div>
        ) : (
          <>
            {scope.length > 0 && (
              <div className="flex flex-wrap gap-2 px-1 pb-2 pt-0.5">
                {scope.map((d) => (
                  <span key={d.id} className="flex max-w-[15rem] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-1 pl-1.5 pr-1 text-xs font-medium text-slate-700">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><File width={13} height={13} /></span>
                    <span className="truncate">{d.name}</span>
                    <button onClick={() => onRemoveScope(d.id)} aria-label={`Stop searching ${d.name}`} className="flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:bg-white hover:text-slate-700"><X width={12} height={12} /></button>
                  </span>
                ))}
              </div>
            )}
            <textarea
              ref={area} value={value} rows={1} maxLength={2000} placeholder={placeholder}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSend(); } }}
              className="block max-h-[180px] w-full resize-none bg-transparent px-3 pb-2.5 pt-2 text-base leading-relaxed text-ink outline-none placeholder:text-slate-400"
            />
            <div className="flex items-center gap-1.5">
              <div ref={menuRef} className="relative">
                <button
                  onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" aria-label="Add or choose documents" title="Add or choose documents"
                  className={`flex h-10 w-10 items-center justify-center rounded-full border transition ${menu ? "border-ink bg-ink text-white" : "border-slate-200 text-slate-600 hover:border-brand-500/40 hover:bg-brand-50 hover:text-brand-600"}`}
                ><Plus width={19} height={19} className={`transition ${menu ? "rotate-45" : ""}`} /></button>
                {menu && (
                  <div role="menu" className="pop absolute bottom-12 left-0 z-20 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_24px_48px_-20px_rgba(15,20,25,.28)]">
                    {[
                      { icon: <Upload />, title: "Upload documents", sub: "PDF, DOCX, TXT, MD or CSV", run: onPickFiles },
                      { icon: <Docs />, title: "Choose documents to search", sub: "Limit answers to specific files", run: onOpenDocs },
                      ...(scope.length ? [{ icon: <X />, title: "Search all documents", sub: "Clear the selection", run: onClearScope }] : []),
                    ].map((it) => (
                      <button key={it.title} role="menuitem" onClick={() => { setMenu(false); it.run(); }} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-brand-50">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 [&>svg]:h-[18px] [&>svg]:w-[18px]">{it.icon}</span>
                        <span className="min-w-0"><span className="block text-sm font-semibold text-ink">{it.title}</span><span className="block text-xs text-slate-500">{it.sub}</span></span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                onClick={startRecording} disabled={!canSpeak} aria-label="Dictate with your voice"
                title={canSpeak ? "Dictate with your voice (your browser may process audio on its vendor's servers)" : "Voice input is not supported in this browser"}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:border-brand-500/40 hover:bg-brand-50 hover:text-brand-600 disabled:cursor-default disabled:opacity-40 disabled:hover:border-slate-200 disabled:hover:bg-transparent disabled:hover:text-slate-600"
              ><Mic width={18} height={18} /></button>
              <span className="flex-1" />
              <span className="hidden pr-1 text-xs text-slate-400 sm:inline">{value.length > 1700 ? `${value.length}/2000` : "Enter to send"}</span>
              <button
                onClick={onSend} disabled={sending || !value.trim()} aria-label="Send"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-600 text-white shadow-[0_10px_20px_-10px_rgba(79,70,229,.8)] transition hover:-translate-y-px hover:bg-brand-500 disabled:translate-y-0 disabled:bg-slate-100 disabled:text-slate-300 disabled:shadow-none"
              ><ArrowUp width={20} height={20} /></button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
