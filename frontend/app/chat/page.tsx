"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "@/components/Composer";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { Chat, Clock, Docs, Menu, Scale, Spinner, Table, Upload, Warn, X, File as FileIcon } from "@/components/icons";
import { MessageView } from "@/components/MessageView";
import { Sidebar } from "@/components/Sidebar";
import { api, ApiError } from "@/lib/api";
import type { ChatMessage, Conversation, DocumentInfo, UploadResult, User } from "@/lib/types";

const SUGGESTIONS = [
  { icon: <FileIcon />, label: "Summarise", q: "Summarise the key points of my documents" },
  { icon: <Scale />, label: "Obligations", q: "What are the main obligations and conditions?" },
  { icon: <Table />, label: "Figures", q: "Which figures and amounts are mentioned?" },
  { icon: <Clock />, label: "Dates", q: "What deadlines and dates are mentioned?" },
];

interface Toast { id: number; tone: "ok" | "warn" | "err"; text: string }

export default function ChatPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [docsLoaded, setDocsLoaded] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sideClosed, setSideClosed] = useState(false);
  const [docsOpen, setDocsOpen] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [deleteAccount, setDeleteAccount] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [config, setConfig] = useState<{ maxUploadBytes: number; chatMode: "llm" | "extractive" } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const toast = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 7000);
  }, []);

  const guard = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) router.replace("/login");
  }, [router]);

  useEffect(() => {
    if (window.innerWidth < 1024) { setSideClosed(true); setDocsOpen(false); }
  }, []);

  const loadDocs = useCallback(async () => {
    try {
      const r = await api<{ documents: DocumentInfo[] }>("/documents");
      setDocuments(r.documents);
      setSelected((s) => new Set([...s].filter((id) => r.documents.some((d) => d.id === id && d.status === "ready"))));
    } catch (e) { guard(e); } finally { setDocsLoaded(true); }
  }, [guard]);

  const loadConversations = useCallback(async () => {
    try { setConversations((await api<{ conversations: Conversation[] }>("/conversations")).conversations); } catch (e) { guard(e); }
  }, [guard]);

  useEffect(() => {
    api<{ maxUploadBytes: number; chatMode: "llm" | "extractive" }>("/config").then(setConfig).catch(() => {});
  }, []);

  useEffect(() => {
    api<{ user: User }>("/auth/me").then((r) => { setUser(r.user); loadDocs(); loadConversations(); }).catch(() => router.replace("/login"));
  }, [router, loadDocs, loadConversations]);

  const processing = documents.some((d) => d.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(loadDocs, 1500);
    return () => clearInterval(t);
  }, [processing, loadDocs]);

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [messages, sending]);

  async function openConversation(id: string) {
    setActiveId(id);
    if (window.innerWidth < 1024) setSideClosed(true);
    try { setMessages((await api<{ messages: ChatMessage[] }>(`/conversations/${id}`)).messages); } catch (e) { guard(e); }
  }

  function newChat() {
    setActiveId(null); setMessages([]);
    if (window.innerWidth < 1024) setSideClosed(true);
  }

  async function removeConversation(id: string) {
    await api(`/conversations/${id}`, { method: "DELETE" }).catch(guard);
    if (id === activeId) newChat();
    loadConversations();
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || sending) return;
    setSending(true); setInput("");
    const optimistic: ChatMessage = { id: `tmp-${Date.now()}`, role: "user", content: q, outcome: null, citations: [], meta: {}, createdAt: Date.now() };
    setMessages((m) => [...m, optimistic]);
    try {
      let id = activeId;
      if (!id) {
        id = (await api<{ conversation: Conversation }>("/conversations", { method: "POST" })).conversation.id;
        setActiveId(id);
      }
      const r = await api<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(`/conversations/${id}/messages`, {
        method: "POST", json: { content: q, documentIds: selected.size ? [...selected] : undefined },
      });
      setMessages((m) => [...m.filter((x) => x.id !== optimistic.id), r.userMessage, r.assistantMessage]);
      loadConversations();
    } catch (e) {
      guard(e);
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setInput(q);
      toast("err", e instanceof ApiError ? e.message : "Could not reach the server.");
    } finally { setSending(false); }
  }

  async function upload(files: File[]) {
    if (!files.length) return;
    const max = config?.maxUploadBytes ?? 25 * 1024 * 1024;
    const tooBig = files.filter((f) => f.size > max);
    tooBig.forEach((f) => toast("err", `${f.name}: larger than the ${Math.round(max / 1024 / 1024)} MB limit.`));
    const fine = files.filter((f) => f.size <= max);
    if (!fine.length) return;
    setDocsOpen(true);
    setUploading(true);
    try {
      const fd = new FormData();
      fine.forEach((f) => fd.append("files", f));
      const r = await api<{ results: UploadResult[] }>("/documents", { method: "POST", body: fd });
      for (const x of r.results) {
        if (!x.ok) toast("err", `${x.name}: ${x.error}`);
        else if (x.outcome === "replaced") toast("ok", `${x.name} replaced with version ${x.document?.version}. The previous version was removed from search.`);
        else if (x.outcome === "unchanged") toast("warn", `${x.name} is identical to the current version, nothing changed.`);
      }
      await loadDocs();
    } catch (e) {
      guard(e);
      toast("err", e instanceof ApiError && e.status !== 500 ? e.message : "The upload could not be completed. The file may be too large or the connection was interrupted.");
    } finally { setUploading(false); }
  }

  async function removeDoc(id: string) {
    await api(`/documents/${id}`, { method: "DELETE" }).catch(guard);
    await loadDocs();
    // Answers quoted from the deleted document are redacted server-side; reload the open conversation.
    if (activeId) openConversation(activeId);
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  const ready = documents.filter((d) => d.status === "ready");
  const scopeDocs = ready.filter((d) => selected.has(d.id));
  const title = conversations.find((c) => c.id === activeId)?.title ?? "New chat";
  const scopeLabel = scopeDocs.length ? `Searching ${scopeDocs.length} selected document${scopeDocs.length > 1 ? "s" : ""}` : `Searching all ${ready.length} document${ready.length === 1 ? "" : "s"}`;

  if (!user) return <div className="flex h-screen items-center justify-center text-slate-400"><Spinner /></div>;

  return (
    <div className="flex h-dvh gap-2.5 overflow-hidden p-2.5 max-lg:p-0">
      <Sidebar
        user={user} conversations={conversations} activeId={activeId} closed={sideClosed}
        onToggle={() => setSideClosed((c) => !c)} onNew={newChat} onOpen={openConversation}
        onDelete={removeConversation} onLogout={logout} onDeleteAccount={() => setDeleteAccount(true)}
      />
      {!sideClosed && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setSideClosed(true)} />}

      <main
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[22px] border border-line bg-white shadow-[0_1px_2px_rgba(15,20,25,.03),0_20px_50px_-34px_rgba(15,20,25,.3)] max-lg:rounded-none max-lg:border-0"
        onDragEnter={(e) => { if (e.dataTransfer.types.includes("Files")) { dragDepth.current++; setDragging(true); } }}
        onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false); } }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); dragDepth.current = 0; setDragging(false); upload([...e.dataTransfer.files]); }}
      >
        <header className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <button onClick={() => setSideClosed(false)} aria-label="Open sidebar" className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 lg:hidden"><Menu /></button>
          <div className="min-w-0 flex-1 pl-1">
            <h1 className="truncate text-[14.5px] font-bold tracking-tight text-ink">{title}</h1>
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <i className={`h-1.5 w-1.5 rounded-full ${ready.length ? "bg-emerald-500 shadow-[0_0_0_3px_#d1fae5]" : "bg-slate-300"}`} />
              {ready.length ? scopeLabel : "No documents yet"}
            </p>
          </div>
          <button
            onClick={() => setDocsOpen((o) => !o)} aria-pressed={docsOpen}
            className={`flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold transition ${docsOpen ? "border-ink bg-brand-50 text-ink" : "border-line text-ink hover:border-ink"}`}
          >
            <Docs width={16} height={16} /> <span className="max-sm:hidden">Documents</span>
            {documents.length > 0 && <em className="flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-ink px-1.5 text-[11px] font-bold not-italic text-white">{documents.length}</em>}
          </button>
        </header>

        <div ref={scroller} className="scroll-thin flex-1 overflow-y-auto">
          {!messages.length ? (
            <div className="fade-in mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center gap-3.5 px-5 py-10 text-center">
              <div className="flex h-[84px] w-[84px] items-center justify-center rounded-full bg-gradient-to-br from-indigo-200 via-brand-500 to-violet-500 p-[3px] shadow-lg shadow-brand-600/25">
                <span className="flex h-full w-full items-center justify-center rounded-full bg-white text-brand-600"><Chat width={34} height={34} /></span>
              </div>
              <h2 className="text-[32px] font-bold leading-tight tracking-tight text-ink">What would you like to know?</h2>
              <p className="max-w-sm text-balance text-slate-500">
                {ready.length
                  ? "Answers come only from your files, and every claim shows the exact passage it came from."
                  : "Upload a PDF, Word file, text or CSV and ask about it in plain language."}
              </p>
              {ready.length > 0 ? (
                <div className="mt-4 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s.label} onClick={() => send(s.q)} className="group flex min-h-[72px] items-center gap-3.5 rounded-[18px] border border-line bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-brand-500/40 hover:shadow-[0_16px_30px_-18px_rgba(79,70,229,.45)]">
                      <i className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 transition group-hover:bg-brand-600 group-hover:text-white [&>svg]:h-[18px] [&>svg]:w-[18px]">{s.icon}</i>
                      <span className="min-w-0"><small className="block text-xs font-semibold text-slate-400">{s.label}</small><b className="block text-[13.5px] font-medium leading-snug text-ink">{s.q}</b></span>
                    </button>
                  ))}
                </div>
              ) : (
                <button onClick={() => { setDocsOpen(true); fileInput.current?.click(); }} className="mt-3 flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition hover:bg-brand-600"><Upload width={17} height={17} /> Upload documents</button>
              )}
            </div>
          ) : (
            <div className="mx-auto w-full max-w-3xl space-y-7 px-4 py-7">
              {messages.map((m) => <MessageView key={m.id} m={m} documents={documents} />)}
              {sending && (
                <div className="fade-in flex items-center gap-3 text-sm text-slate-500">
                  <Spinner className="text-brand-600" /> Searching your documents and verifying citations…
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-4 pb-4 pt-1 max-sm:px-2.5">
          {config?.chatMode === "extractive" && (
            <p className="mx-auto mb-2 flex max-w-3xl items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-800"><Warn width={14} height={14} className="mt-px shrink-0" /> No AI model is configured on this server, so answers are the closest passages from your documents, quoted verbatim.</p>
          )}
          <Composer
            value={input} onChange={setInput} onSend={() => send(input)} sending={sending}
            placeholder={ready.length ? "Ask a question about your documents…" : "Upload a document to get started"}
            scope={scopeDocs} onRemoveScope={(id) => setSelected((s) => { const n = new Set(s); n.delete(id); return n; })} onClearScope={() => setSelected(new Set())}
            onPickFiles={() => { setDocsOpen(true); fileInput.current?.click(); }} onOpenDocs={() => setDocsOpen(true)}
            onError={(m) => toast("err", m)}
          />
        </div>

        {dragging && (
          <div className="pointer-events-none absolute inset-2.5 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-brand-500 bg-brand-50/95 text-base font-bold text-brand-700">
            <Upload className="mr-2" /> Drop files to upload
          </div>
        )}
      </main>

      {docsOpen && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setDocsOpen(false)} />}
      <aside className={`${docsOpen ? "flex" : "hidden"} fixed inset-y-2.5 right-2.5 z-40 w-[min(23rem,92vw)] flex-col overflow-hidden rounded-[22px] border border-line bg-white shadow-xl lg:static lg:z-auto lg:w-80 lg:shrink-0 lg:shadow-none`}>
        <DocumentsPanel
          documents={documents} loaded={docsLoaded} selected={selected} uploading={uploading} inputRef={fileInput}
          onToggle={(id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; })}
          onUpload={upload} onDelete={removeDoc} onClose={() => setDocsOpen(false)}
        />
      </aside>

      <div aria-live="polite" className="pointer-events-none fixed bottom-24 left-1/2 z-50 flex w-[min(30rem,92vw)] -translate-x-1/2 flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className={`pop pointer-events-auto flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13.5px] font-medium shadow-lg ${t.tone === "ok" ? "bg-ink text-white" : t.tone === "warn" ? "bg-amber-100 text-amber-900" : "bg-red-600 text-white"}`}>
            <span className="flex-1">{t.text}</span>
            <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><X width={15} height={15} /></button>
          </div>
        ))}
      </div>

      {deleteAccount && <DeleteAccount onClose={() => setDeleteAccount(false)} onDone={() => router.replace("/login")} />}
    </div>
  );
}

function DeleteAccount({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try { await api("/auth/delete-account", { method: "POST", json: { password } }); onDone(); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Failed"); setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4">
      <form onSubmit={go} className="pop w-full max-w-sm space-y-4 rounded-3xl bg-white p-6 shadow-2xl">
        <h2 className="text-lg font-bold">Delete your account?</h2>
        <p className="text-sm leading-relaxed text-slate-600">This permanently removes your documents, their indexed text, original files and all conversations. It cannot be undone.</p>
        <input type="password" required placeholder="Confirm your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password"
          className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-red-500 focus:ring-4 focus:ring-red-100" />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button disabled={busy} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">Delete everything</button>
        </div>
      </form>
    </div>
  );
}
