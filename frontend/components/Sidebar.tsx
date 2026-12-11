"use client";

import { useEffect, useRef, useState } from "react";
import type { Conversation, User } from "@/lib/types";
import { Chat, Logo, Logout, PanelLeft, Plus, Search, Trash, X } from "./icons";

interface Props {
  user: User;
  conversations: Conversation[];
  activeId: string | null;
  closed: boolean;
  onToggle: () => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onLogout: () => void;
  onDeleteAccount: () => void;
}

const startOfDay = (t: number) => new Date(new Date(t).toDateString()).getTime();
function group(c: Conversation): string {
  const d = (startOfDay(Date.now()) - startOfDay(c.updatedAt)) / 86_400_000;
  return d < 1 ? "Today" : d < 2 ? "Yesterday" : d < 8 ? "Previous 7 days" : "Older";
}

export function Sidebar({ user, conversations, activeId, closed, onToggle, onNew, onOpen, onDelete, onLogout, onDeleteAccount }: Props) {
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  const shown = conversations.filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = ["Today", "Yesterday", "Previous 7 days", "Older"].map((g) => [g, shown.filter((c) => group(c) === g)] as const).filter(([, l]) => l.length);

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-[min(18.5rem,86vw)] flex-col bg-porcelain px-3 pb-3 pt-4 transition-[width,transform] duration-200 max-lg:border-r max-lg:border-line lg:static lg:z-auto lg:bg-transparent lg:px-1 ${
        closed ? "max-lg:-translate-x-[112%] max-lg:invisible lg:w-14 lg:items-center" : "lg:w-64"
      }`}
    >
      <div className={`flex items-center ${closed ? "flex-col gap-3" : "justify-between pl-1.5 pr-1"}`}>
        <button onClick={closed ? onToggle : undefined} aria-label={closed ? "Open sidebar" : undefined} className="flex items-center gap-2.5">
          <Logo width={30} height={30} />
          {!closed && <b className="text-xl font-extrabold tracking-tight text-ink">DocChat</b>}
        </button>
        <button onClick={onToggle} aria-label={closed ? "Open sidebar" : "Close sidebar"} className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-black/5 hover:text-ink">
          <PanelLeft />
        </button>
      </div>

      <button
        onClick={onNew}
        className={`mt-4 flex items-center justify-center gap-2 rounded-full bg-ink text-sm font-semibold text-white shadow-[0_10px_20px_-12px_rgba(15,20,25,.6)] transition hover:bg-brand-600 active:scale-[0.99] ${closed ? "h-10 w-10" : "min-h-11 w-full"}`}
        aria-label="New chat" title="New chat"
      >
        <Plus width={17} height={17} /> {!closed && "New chat"}
      </button>

      {!closed && (
        <>
          <label className="mt-3 flex min-h-10 items-center gap-2 rounded-full border border-line bg-white px-3.5 text-slate-400 transition focus-within:border-brand-500/60 focus-within:ring-4 focus-within:ring-brand-100">
            <Search width={15} height={15} />
            <input
              value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats"
              className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-slate-400"
            />
            {q && <button onClick={() => setQ("")} aria-label="Clear search"><X width={14} height={14} /></button>}
          </label>

          <nav aria-label="Conversations" className="scroll-thin mt-2 min-h-0 flex-1 overflow-y-auto">
            {!groups.length && (
              <div className="mt-8 flex flex-col items-center gap-2 px-4 text-center text-[13px] text-slate-400">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-slate-300 shadow-sm"><Chat /></span>
                {q ? "No chats match your search" : "Your conversations will appear here"}
              </div>
            )}
            {groups.map(([name, list]) => (
              <div key={name}>
                <h3 className="px-3 pb-1.5 pt-4 text-[11.5px] font-semibold text-slate-400">{name}</h3>
                {list.map((c) => (
                  <div key={c.id} className={`group mb-0.5 flex items-center rounded-xl border pr-1 transition ${c.id === activeId ? "border-line bg-white shadow-[0_4px_14px_-8px_rgba(15,20,25,.25)]" : "border-transparent hover:bg-white/70"}`}>
                    {c.id === activeId && <span className="ml-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />}
                    <button onClick={() => onOpen(c.id)} title={c.title} className={`min-h-10 min-w-0 flex-1 truncate py-2 pr-2 text-left text-[13.5px] ${c.id === activeId ? "pl-2 font-semibold text-ink" : "pl-3 font-medium text-slate-600"}`}>{c.title}</button>
                    <button onClick={() => onDelete(c.id)} aria-label={`Delete chat ${c.title}`} className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100 max-lg:opacity-70"><Trash width={15} height={15} /></button>
                  </div>
                ))}
              </div>
            ))}
          </nav>
        </>
      )}
      {closed && <div className="flex-1" />}

      <div ref={menuRef} className="relative mt-2">
        {menu && (
          <div role="menu" className="pop absolute bottom-14 left-0 z-20 w-60 rounded-2xl border border-line bg-white p-1.5 shadow-[0_24px_48px_-20px_rgba(15,20,25,.28)]">
            <button role="menuitem" onClick={onLogout} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-ink hover:bg-slate-50"><Logout width={16} height={16} /> Sign out</button>
            <button role="menuitem" onClick={() => { setMenu(false); onDeleteAccount(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-600 hover:bg-red-50"><Trash width={16} height={16} /> Delete account and data</button>
          </div>
        )}
        <button
          onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} title={user.email}
          className={`flex items-center gap-2.5 border border-line bg-white text-left transition hover:border-slate-300 ${closed ? "h-10 w-10 justify-center rounded-full" : "w-full rounded-full p-2"}`}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold uppercase text-brand-700">{user.email[0]}</span>
          {!closed && (
            <span className="min-w-0 flex-1 leading-tight">
              <b className="block truncate text-[13px] font-bold text-ink">{user.email.split("@")[0]}</b>
              <small className="block truncate text-[11.5px] text-slate-500">{user.email}</small>
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
