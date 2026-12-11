"use client";

import { useRef, useState } from "react";
import { fmtBytes } from "@/lib/api";
import type { DocumentInfo, UploadResult } from "@/lib/types";
import { Check, Download, File, Spinner, Trash, Upload, Warn } from "./icons";

interface Props {
  documents: DocumentInfo[];
  loaded: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onUpload: (files: File[]) => Promise<UploadResult[]>;
  onDelete: (id: string) => Promise<void>;
}

const ACCEPT = ".pdf,.docx,.txt,.md,.csv";

export function DocumentsPanel({ documents, loaded, selected, onToggle, onUpload, onDelete }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notices, setNotices] = useState<{ id: number; tone: "ok" | "warn" | "err"; text: string }[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);

  const notify = (tone: "ok" | "warn" | "err", text: string) => {
    const id = Date.now() + Math.random();
    setNotices((n) => [...n, { id, tone, text }]);
    setTimeout(() => setNotices((n) => n.filter((x) => x.id !== id)), 8000);
  };

  async function handle(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    try {
      const results = await onUpload(files);
      for (const r of results) {
        if (!r.ok) notify("err", `${r.name}: ${r.error}`);
        else if (r.outcome === "replaced") notify("ok", `${r.name} replaced with version ${r.document?.version}. The previous version was removed from search.`);
        else if (r.outcome === "unchanged") notify("warn", `${r.name} is identical to the current version, nothing changed.`);
      }
    } catch (e) {
      notify("err", e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Your documents</h2>
        <p className="mt-0.5 text-xs text-slate-500">Private to your account. Uploading a file with the same name replaces the old version.</p>

        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); handle([...e.dataTransfer.files]); }}
          onClick={() => input.current?.click()}
          role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") input.current?.click(); }}
          className={`mt-3 flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition ${
            drag ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-slate-50/60 hover:border-brand-500/60 hover:bg-brand-50/50"
          }`}
        >
          {uploading ? <Spinner className="text-brand-600" /> : <Upload className="text-slate-400" />}
          <span className="text-sm font-medium text-slate-700">{uploading ? "Uploading…" : "Drop files or click to upload"}</span>
          <span className="text-xs text-slate-500">PDF, DOCX, TXT, MD, CSV</span>
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => handle([...(e.target.files ?? [])])} />
        </div>

        <div aria-live="polite" className="mt-2 space-y-2">
          {notices.map((n) => (
            <p key={n.id} className={`fade-in rounded-lg px-3 py-2 text-xs ${n.tone === "ok" ? "bg-emerald-50 text-emerald-800" : n.tone === "warn" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"}`}>
              {n.text}
            </p>
          ))}
        </div>
      </div>

      <ul className="scroll-thin flex-1 space-y-2.5 overflow-y-auto bg-slate-50/60 p-3">
        {!loaded && <li className="p-4 text-center text-sm text-slate-400">Loading…</li>}
        {loaded && !documents.length && (
          <li className="rounded-xl bg-slate-100/70 p-5 text-center text-sm text-slate-500">
            <File className="mx-auto mb-2 text-slate-400" />
            No documents yet. Upload one to start asking questions.
          </li>
        )}
        {documents.map((d) => {
          const ready = d.status === "ready";
          return (
            <li key={d.id} className="fade-in rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition hover:shadow-md">
              <div className="flex items-start gap-2">
                <input
                  type="checkbox" aria-label={`Search only in ${d.name}`} disabled={!ready}
                  checked={selected.has(d.id)} onChange={() => onToggle(d.id)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900" title={d.name}>{d.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">v{d.version}</span>
                    <span>{fmtBytes(d.sizeBytes)}</span>
                    {d.pageCount !== null && <span>· {d.pageCount} {d.pageCount === 1 ? "page" : "pages"}</span>}
                    {ready && <span>· {d.chunkCount} {d.chunkCount === 1 ? "passage" : "passages"}</span>}
                  </div>
                  <div className="mt-1.5">
                    {d.status === "processing" && <span className="inline-flex items-center gap-1.5 text-xs text-brand-600"><Spinner width={14} height={14} /> Reading and indexing…</span>}
                    {ready && <span className="inline-flex items-center gap-1 text-xs text-emerald-600"><Check width={14} height={14} /> Ready to search</span>}
                    {d.status === "failed" && <span className="inline-flex items-start gap-1 text-xs text-red-600"><Warn width={14} height={14} className="mt-0.5 shrink-0" /> {d.error}</span>}
                  </div>
                  {d.warnings.map((w, i) => (
                    <p key={i} className="mt-1.5 flex items-start gap-1 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800"><Warn width={14} height={14} className="mt-0.5 shrink-0" /> {w}</p>
                  ))}
                </div>
              </div>

              <div className="mt-2 flex items-center justify-end gap-1 border-t border-slate-100 pt-2">
                {confirming === d.id ? (
                  <>
                    <span className="mr-auto text-xs text-slate-600">Delete permanently, including answers quoted from it?</span>
                    <button onClick={() => setConfirming(null)} className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100">Cancel</button>
                    <button onClick={async () => { setConfirming(null); await onDelete(d.id); }} className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700">Delete</button>
                  </>
                ) : (
                  <>
                    <a href={`/api/documents/${d.id}/file`} title="Download original" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"><Download width={16} height={16} /></a>
                    <button onClick={() => setConfirming(d.id)} title="Delete" aria-label={`Delete ${d.name}`} className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"><Trash width={16} height={16} /></button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
