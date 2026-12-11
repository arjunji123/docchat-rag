"use client";

import { useRef, useState } from "react";
import { fmtBytes } from "@/lib/api";
import type { DocumentInfo } from "@/lib/types";
import { Check, Download, Spinner, Trash, Upload, Warn, X } from "./icons";

interface Props {
  documents: DocumentInfo[];
  loaded: boolean;
  selected: Set<string>;
  uploading: boolean;
  onToggle: (id: string) => void;
  onUpload: (files: File[]) => void;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

const ACCEPT = ".pdf,.docx,.txt,.md,.csv";
const ext = (n: string) => (n.split(".").pop() ?? "").slice(0, 4).toUpperCase();
const tint: Record<string, string> = { PDF: "bg-rose-50 text-rose-600", DOCX: "bg-sky-50 text-sky-600", CSV: "bg-emerald-50 text-emerald-600", TXT: "bg-slate-100 text-slate-600", MD: "bg-violet-50 text-violet-600" };

export function DocumentsPanel({ documents, loaded, selected, uploading, onToggle, onUpload, onDelete, onClose, inputRef }: Props) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">Documents</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">Private to you. Tick files to limit answers to them.</p>
        </div>
        <button onClick={onClose} aria-label="Close documents" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-ink"><X width={17} height={17} /></button>
      </div>

      <div className="px-4">
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); onUpload([...e.dataTransfer.files]); }}
          onClick={() => input.current?.click()} role="button" tabIndex={0}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") input.current?.click(); }}
          className={`flex cursor-pointer items-center gap-3 rounded-2xl border border-dashed px-4 py-3.5 transition ${drag ? "border-brand-500 bg-brand-50" : "border-slate-300 bg-slate-50/70 hover:border-brand-500/60 hover:bg-brand-50/60"}`}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 shadow-sm">{uploading ? <Spinner /> : <Upload />}</span>
          <span className="min-w-0 text-left">
            <b className="block text-sm font-semibold text-ink">{uploading ? "Uploading…" : "Upload documents"}</b>
            <small className="block text-xs text-slate-500">Drop files here or browse · PDF, DOCX, TXT, MD, CSV</small>
          </span>
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { onUpload([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between px-5 text-[11.5px] font-semibold text-slate-400">
        <span>{documents.length} {documents.length === 1 ? "file" : "files"}</span>
        {selected.size > 0 && <span className="text-brand-600">{selected.size} selected</span>}
      </div>

      <ul className="scroll-thin mt-2 flex-1 space-y-2 overflow-y-auto px-4 pb-4">
        {!loaded && <li className="p-6 text-center text-sm text-slate-400">Loading…</li>}
        {loaded && !documents.length && (
          <li className="mt-4 rounded-2xl bg-slate-50 p-6 text-center text-sm text-slate-500">No documents yet.<br />Upload one to start asking questions.</li>
        )}
        {documents.map((d) => {
          const ready = d.status === "ready";
          const on = selected.has(d.id);
          const E = ext(d.name);
          return (
            <li key={d.id} className={`fade-in overflow-hidden rounded-2xl border bg-white transition ${on ? "border-brand-500/60 ring-4 ring-brand-100" : "border-line hover:border-slate-300"}`}>
              <div className="flex items-center gap-3 p-3">
                <button
                  onClick={() => ready && onToggle(d.id)} disabled={!ready} aria-pressed={on} aria-label={`${on ? "Stop searching" : "Search only in"} ${d.name}`}
                  className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold tracking-wide transition disabled:cursor-default ${on ? "bg-brand-600 text-white" : tint[E] ?? "bg-slate-100 text-slate-600"}`}
                >
                  {on ? <Check width={20} height={20} /> : E}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink" title={d.name}>{d.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                    <span className="rounded-md bg-slate-100 px-1.5 py-px font-semibold text-slate-600">v{d.version}</span>
                    <span>{fmtBytes(d.sizeBytes)}</span>
                    {d.pageCount !== null && <span>· {d.pageCount} {d.pageCount === 1 ? "page" : "pages"}</span>}
                  </p>
                </div>
                {confirming !== d.id && (
                  <div className="flex shrink-0 items-center">
                    <a href={`/api/documents/${d.id}/file`} title="Download original" aria-label={`Download ${d.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-ink"><Download width={16} height={16} /></a>
                    <button onClick={() => setConfirming(d.id)} title="Delete" aria-label={`Delete ${d.name}`} className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash width={16} height={16} /></button>
                  </div>
                )}
              </div>

              <div className="px-3 pb-3 text-xs">
                {d.status === "processing" && <p className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 font-medium text-brand-700"><Spinner width={13} height={13} /> Reading and indexing…</p>}
                {ready && <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700"><Check width={13} height={13} /> Ready · {d.chunkCount} {d.chunkCount === 1 ? "passage" : "passages"}</p>}
                {d.status === "failed" && <p className="flex items-start gap-1.5 rounded-xl bg-red-50 px-2.5 py-2 font-medium text-red-700"><Warn width={14} height={14} className="mt-px shrink-0" /> {d.error}</p>}
                {d.warnings.map((w, i) => (
                  <p key={i} className="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-50 px-2.5 py-2 text-amber-800"><Warn width={14} height={14} className="mt-px shrink-0" /> {w}</p>
                ))}
              </div>

              {confirming === d.id && (
                <div className="pop flex items-center gap-2 border-t border-red-100 bg-red-50/70 px-3 py-2.5">
                  <span className="mr-auto text-xs text-red-800">Delete permanently, including answers quoted from it?</span>
                  <button onClick={() => setConfirming(null)} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-white">Cancel</button>
                  <button onClick={async () => { setConfirming(null); await onDelete(d.id); }} className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700">Delete</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
