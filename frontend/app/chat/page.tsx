"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { Chat, File, Logo, Menu, Plus, Send, Spinner, Trash, X } from "@/components/icons";
import { MessageView } from "@/components/MessageView";
import { api, ApiError } from "@/lib/api";
import type { ChatMessage, Conversation, DocumentInfo, UploadResult, User } from "@/lib/types";

const SUGGESTIONS = [
  "Summarise the key obligations in this contract",
  "What are the payment terms and deadlines?",
  "Which figures changed between quarters?",
];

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
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<"chats" | "docs" | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [deleteAccount, setDeleteAccount] = useState(false);
  const [config, setConfig] = useState<{ maxUploadBytes: number; chatMode: "llm" | "extractive" } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const guard = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) router.replace("/login");
  }, [router]);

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

  // Poll while any document is still being processed.
  const processing = documents.some((d) => d.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(loadDocs, 1500);
    return () => clearInterval(t);
  }, [processing, loadDocs]);

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [messages, sending]);

  async function openConversation(id: string) {
    setActiveId(id); setPanel(null); setError(null);
    try { setMessages((await api<{ messages: ChatMessage[] }>(`/conversations/${id}`)).messages); } catch (e) { guard(e); }
  }

  function newChat() { setActiveId(null); setMessages([]); setError(null); setPanel(null); }

  async function removeConversation(id: string) {
    await api(`/conversations/${id}`, { method: "DELETE" }).catch(guard);
    if (id === activeId) newChat();
    loadConversations();
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || sending) return;
    setError(null); setSending(true); setInput("");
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
      setError(e instanceof ApiError ? e.message : "Could not reach the server.");
    } finally { setSending(false); }
  }

  async function upload(files: File[]): Promise<UploadResult[]> {
    const max = config?.maxUploadBytes ?? 25 * 1024 * 1024;
    const tooBig: UploadResult[] = files.filter((f) => f.size > max).map((f) => ({ name: f.name, ok: false, error: `This file is larger than the ${Math.round(max / 1024 / 1024)} MB limit.` }));
    const fine = files.filter((f) => f.size <= max);
    if (!fine.length) return tooBig;
    const fd = new FormData();
    fine.forEach((f) => fd.append("files", f));
    try {
      const r = await api<{ results: UploadResult[] }>("/documents", { method: "POST", body: fd });
      await loadDocs();
      return [...tooBig, ...r.results];
    } catch (e) {
      if (e instanceof ApiError && e.status !== 500) throw e;
      throw new Error("The upload could not be completed. The file may be too large or the connection was interrupted.");
    }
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

  const readyCount = documents.filter((d) => d.status === "ready").length;
  const scopeLabel = selected.size ? `Searching ${selected.size} selected document${selected.size > 1 ? "s" : ""}` : `Searching all ${readyCount} ready document${readyCount === 1 ? "" : "s"}`;

  if (!user) return <div className="flex h-screen items-center justify-center text-slate-400"><Spinner /></div>;

  return (
    <div className="flex h-screen overflow-hidden bg-[#f6f7fb]">
      {/* Conversations */}
      <aside className={`${panel === "chats" ? "flex" : "hidden"} fixed inset-y-0 left-0 z-30 w-72 flex-col border-r border-slate-200/80 bg-white lg:static lg:flex`}>
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-2.5 font-semibold"><Logo width={26} height={26} /> DocChat</div>
          <button className="lg:hidden" onClick={() => setPanel(null)} aria-label="Close"><X /></button>
        </div>
        <div className="px-3">
          <button onClick={newChat} className="flex w-full items-center gap-2 rounded-xl bg-gradient-to-b from-brand-500 to-brand-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/20 transition hover:brightness-110 active:scale-[0.99]"><Plus width={16} height={16} /> New chat</button>
        </div>
        <p className="mt-5 px-6 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Recent</p>
        <ul className="scroll-thin mt-1.5 flex-1 space-y-0.5 overflow-y-auto px-3">
          {conversations.map((c) => (
            <li key={c.id} className={`group flex items-center rounded-lg ${c.id === activeId ? "bg-brand-50 ring-1 ring-brand-100" : "hover:bg-slate-100"}`}>
              <button onClick={() => openConversation(c.id)} className={`min-w-0 flex-1 truncate px-3 py-2.5 text-left text-sm ${c.id === activeId ? "font-medium text-brand-700" : "text-slate-700"}`}>{c.title}</button>
              <button onClick={() => removeConversation(c.id)} aria-label={`Delete chat ${c.title}`} className="mr-1 hidden rounded p-1.5 text-slate-400 hover:bg-white hover:text-red-600 group-hover:block"><Trash width={15} height={15} /></button>
            </li>
          ))}
          {!conversations.length && <li className="px-3 py-2 text-sm text-slate-400">No conversations yet</li>}
        </ul>
        <div className="relative border-t border-slate-200 p-3">
          <button onClick={() => setAccountOpen((o) => !o)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-100">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold uppercase text-brand-700">{user.email[0]}</span>
            <span className="min-w-0 flex-1 truncate text-slate-700">{user.email}</span>
          </button>
          {accountOpen && (
            <div className="fade-in absolute bottom-16 left-3 right-3 space-y-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
              <button onClick={logout} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100">Sign out</button>
              <button onClick={() => { setDeleteAccount(true); setAccountOpen(false); }} className="w-full rounded-lg px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50">Delete account and all data</button>
            </div>
          )}
        </div>
      </aside>

      {/* Chat */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button onClick={() => setPanel("chats")} aria-label="Open conversations"><Menu /></button>
          <span className="font-semibold">DocChat</span>
          <button onClick={() => setPanel("docs")} aria-label="Open documents"><File /></button>
        </header>

        <div ref={scroller} className="scroll-thin flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
            {!messages.length && (
              <div className="fade-in mt-12 text-center">
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-lg shadow-brand-600/30"><Chat width={30} height={30} /></div>
                <h1 className="bg-gradient-to-r from-slate-900 to-brand-700 bg-clip-text text-3xl font-semibold tracking-tight text-transparent">What would you like to know?</h1>
                <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-500">
                  {readyCount
                    ? "Answers come only from your files, and every claim shows the exact passage it came from. If it is not in your documents, you will be told."
                    : "Upload a PDF, Word file, text or CSV from the panel on the right to get started."}
                </p>
                {readyCount > 0 && (
                  <div className="mx-auto mt-8 grid max-w-2xl gap-3 sm:grid-cols-3">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} onClick={() => send(s)} className="group rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm text-slate-600 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-500/50 hover:shadow-md">
                        <span className="mb-2 flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 transition group-hover:bg-brand-600 group-hover:text-white"><Send width={14} height={14} /></span>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {messages.map((m) => <MessageView key={m.id} m={m} documents={documents} />)}
            {sending && (
              <div className="fade-in flex items-center gap-3 text-sm text-slate-500">
                <Spinner className="text-brand-600" /> Searching your documents and verifying citations…
              </div>
            )}
          </div>
        </div>

        <div className="bg-gradient-to-t from-[#f6f7fb] via-[#f6f7fb] to-transparent px-4 pb-4 pt-2">
          <div className="mx-auto max-w-3xl">
            {config?.chatMode === "extractive" && <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">No AI model is configured on this server (ANTHROPIC_API_KEY), so answers are the closest passages from your documents, quoted verbatim. Nothing is summarised or combined.</p>}
            {error && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex items-end gap-2 rounded-3xl border border-slate-200 bg-white p-2.5 pl-4 shadow-lg shadow-slate-900/5 transition focus-within:border-brand-500/60 focus-within:ring-4 focus-within:ring-brand-100">
              <textarea
                value={input} onChange={(e) => setInput(e.target.value)} rows={1} maxLength={2000}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
                placeholder={readyCount ? "Ask a question about your documents…" : "Upload a document first"}
                className="max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none placeholder:text-slate-400"
              />
              <button disabled={sending || !input.trim()} aria-label="Send" className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-b from-brand-500 to-brand-600 text-white shadow-md shadow-brand-600/30 transition hover:brightness-110 disabled:opacity-30 disabled:shadow-none"><Send /></button>
            </form>
            <p className="mt-1.5 flex items-center justify-between px-1 text-xs text-slate-400">
              <span>{scopeLabel}{selected.size > 0 && <button onClick={() => setSelected(new Set())} className="ml-2 text-brand-600 hover:underline">Search all</button>}</span>
              <span>Shift+Enter for a new line</span>
            </p>
          </div>
        </div>
      </main>

      {/* Documents */}
      <aside className={`${panel === "docs" ? "flex" : "hidden"} fixed inset-y-0 right-0 z-30 w-80 flex-col border-l border-slate-200/80 bg-white lg:static lg:flex`}>
        <button className="absolute right-3 top-3 lg:hidden" onClick={() => setPanel(null)} aria-label="Close"><X /></button>
        <DocumentsPanel
          documents={documents} loaded={docsLoaded} selected={selected}
          onToggle={(id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; })}
          onUpload={upload} onDelete={removeDoc}
        />
      </aside>
      {panel && <div className="fixed inset-0 z-20 bg-slate-900/30 lg:hidden" onClick={() => setPanel(null)} />}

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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <form onSubmit={go} className="fade-in w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-semibold">Delete your account?</h2>
        <p className="text-sm text-slate-600">This permanently removes your documents, their indexed text, original files and all conversations. It cannot be undone.</p>
        <input type="password" required placeholder="Confirm your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password"
          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100" />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">Cancel</button>
          <button disabled={busy} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60">Delete everything</button>
        </div>
      </form>
    </div>
  );
}
