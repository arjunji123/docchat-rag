"use client";

import { Fragment, useState } from "react";
import type { ChatMessage, Citation, DocumentInfo } from "@/lib/types";
import { Chevron, File, Shield, Warn } from "./icons";

const pageLabel = (c: Citation) =>
  c.pageStart === null ? null : c.pageEnd && c.pageEnd !== c.pageStart ? `pp. ${c.pageStart}–${c.pageEnd}` : `p. ${c.pageStart}`;

/** Renders the passage with the verified quote highlighted when it appears verbatim. */
function Passage({ text, quotes }: { text: string; quotes: string[] }) {
  const ranges: [number, number][] = [];
  const lower = text.toLowerCase();
  for (const q of quotes) {
    for (const frag of q.split(/\.{3,}|…/).map((f) => f.trim()).filter(Boolean)) {
      const at = lower.indexOf(frag.toLowerCase());
      if (at >= 0) ranges.push([at, at + frag.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  ranges.forEach(([s, e], i) => {
    if (s < pos) return;
    parts.push(<Fragment key={`t${i}`}>{text.slice(pos, s)}</Fragment>);
    parts.push(<mark key={`m${i}`} className="rounded bg-amber-200/70 px-0.5 text-slate-900">{text.slice(s, e)}</mark>);
    pos = e;
  });
  parts.push(<Fragment key="end">{text.slice(pos)}</Fragment>);
  return <pre className="scroll-thin max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700">{parts}</pre>;
}

function SourceCard({ c, doc, open, onToggle }: { c: Citation; doc: DocumentInfo | undefined; open: boolean; onToggle: () => void }) {
  const outdated = doc && doc.version > c.version;
  return (
    <div id={`src-${c.n}`} className="rounded-2xl border border-slate-200 bg-white transition hover:border-slate-300">
      <button onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 p-3 text-left">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-semibold text-white">{c.n}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-slate-900">
            <File width={14} height={14} className="text-slate-400" />
            <span className="truncate">{c.documentName}</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">v{c.version}</span>
            {pageLabel(c) && <span className="text-xs font-normal text-slate-500">{pageLabel(c)}</span>}
            {c.section && <span className="truncate text-xs font-normal text-slate-500">· {c.section}</span>}
          </span>
          {outdated && (
            <span className="mt-1 flex items-center gap-1 text-xs text-amber-700"><Warn width={13} height={13} /> This answer used version {c.version}; the document has since been replaced by version {doc!.version}. Ask again for a current answer.</span>
          )}
          <span className="mt-1 block text-sm italic text-slate-600">“{c.quotes[0]}”</span>
        </span>
        <Chevron width={16} height={16} className={`mt-1 shrink-0 text-slate-400 transition ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="fade-in space-y-2 border-t border-slate-100 p-3">
          {c.quotes.length > 1 && (
            <ul className="space-y-1 text-sm italic text-slate-600">{c.quotes.slice(1).map((q, i) => <li key={i}>“{q}”</li>)}</ul>
          )}
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Full passage as stored</p>
          <Passage text={c.passage} quotes={c.quotes} />
        </div>
      )}
    </div>
  );
}

export function MessageView({ m, documents }: { m: ChatMessage; documents: DocumentInfo[] }) {
  const [openN, setOpenN] = useState<number | null>(null);

  if (m.role === "user") {
    return (
      <div className="fade-in flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl rounded-br-lg bg-gradient-to-br from-brand-500 to-brand-600 px-4 py-2.5 text-[15px] text-white shadow-md shadow-brand-600/20">{m.content}</p>
      </div>
    );
  }

  const byId = new Map(documents.map((d) => [d.id, d]));
  const cites = new Map(m.citations.map((c) => [c.n, c]));
  const abstained = m.outcome === "abstained" || m.outcome === "removed";

  // Plain text only: model output is never interpreted as markup, so it cannot render links or images.
  const body = m.content.split(/(\[\d+\])/g).map((part, i) => {
    const n = /^\[(\d+)\]$/.exec(part);
    if (n && cites.has(Number(n[1]))) {
      const num = Number(n[1]);
      return (
        <button
          key={i}
          onClick={() => { setOpenN(num); document.getElementById(`src-${num}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }}
          className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-100 px-1.5 align-text-top text-[11px] font-semibold text-brand-700 transition hover:bg-brand-600 hover:text-white"
          aria-label={`Show source ${num}`}
        >{num}</button>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });

  return (
    <div className="fade-in flex gap-3">
      <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${abstained ? "bg-slate-200 text-slate-500" : "bg-emerald-100 text-emerald-700"}`}>
        <Shield width={15} height={15} />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <div className={`rounded-3xl rounded-tl-lg px-5 py-3.5 text-[15px] leading-relaxed shadow-sm ${abstained ? "border border-slate-200 bg-slate-100 text-slate-700" : "border border-slate-200 bg-white text-slate-800"}`}>
          <p className="whitespace-pre-wrap break-words">{body}</p>
          {m.meta.notFound && !abstained && (
            <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500"><span className="font-medium">Not found in your documents:</span> {m.meta.notFound}</p>
          )}
          {m.meta.notFound && m.outcome === "abstained" && m.meta.reason === "unsupported" && (
            <p className="mt-2 text-xs text-slate-500">{m.meta.notFound}</p>
          )}
          {!!m.meta.droppedClaims && (
            <p className="mt-3 flex items-start gap-1.5 border-t border-slate-100 pt-2 text-xs text-amber-700">
              <Warn width={13} height={13} className="mt-0.5 shrink-0" />
              {m.meta.droppedClaims} statement{m.meta.droppedClaims > 1 ? "s" : ""} could not be verified against your documents and {m.meta.droppedClaims > 1 ? "were" : "was"} left out.
            </p>
          )}
        </div>

        {m.citations.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Sources</p>
            {m.citations.map((c) => (
              <SourceCard key={c.n} c={c} doc={byId.get(c.documentId)} open={openN === c.n} onToggle={() => setOpenN(openN === c.n ? null : c.n)} />
            ))}
          </div>
        )}
        {m.outcome === "answered" && m.meta.documentsSearched !== undefined && (
          <p className="text-xs text-slate-400">
            Checked {m.meta.passagesConsidered} passage{m.meta.passagesConsidered === 1 ? "" : "s"} from {m.meta.documentsSearched} document{m.meta.documentsSearched === 1 ? "" : "s"}. Quotes are verified against the stored text.
          </p>
        )}
      </div>
    </div>
  );
}
