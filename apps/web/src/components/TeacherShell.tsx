"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  Camera,
  CheckSquare,
  ClipboardCheck,
  ExternalLink,
  FileText,
  LogOut,
  Shield,
  Users,
} from "lucide-react";
import {
  clearAllOfflineData,
  countPendingSubmissions,
  QUEUE_CHANGED_EVENT,
} from "@/lib/offlineDb";

const NAV_ITEMS = [
  { href: "/corrigir", label: "Corrigir", mobileLabel: "Corrigir", icon: Camera, showQueueBadge: true },
  { href: "/avaliacoes", label: "Avaliações", mobileLabel: "Provas", icon: FileText },
  { href: "/turmas", label: "Turmas", mobileLabel: "Turmas", icon: Users },
  { href: "/questoes", label: "Questões", mobileLabel: "Questões", icon: BookOpen },
  { href: "/so-gabarito", label: "Só Gabarito", mobileLabel: "Gabarito", icon: CheckSquare, desktopOnly: true },
  { href: "/correcoes", label: "Correções", mobileLabel: "Notas", icon: ClipboardCheck },
];

export function TeacherShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [pendingCount, setPendingCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const updateCount = () => {
      void countPendingSubmissions().then(setPendingCount).catch(() => undefined);
    };
    updateCount();
    window.addEventListener(QUEUE_CHANGED_EVENT, updateCount);
    let active = true;
    void fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { isAdmin?: boolean } } | null) => {
        if (active && data?.user?.isAdmin) {
          setIsAdmin(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      window.removeEventListener(QUEUE_CHANGED_EVENT, updateCount);
    };
  }, []);

  async function handleLogout() {
    const pending = await countPendingSubmissions().catch(() => 0);
    if (pending > 0) {
      const confirmed = window.confirm(
        `Há ${pending} ${pending === 1 ? "prova aguardando envio" : "provas aguardando envio"} neste dispositivo. Sair agora apagará a fila e os dados locais. Deseja continuar?`,
      );
      if (!confirmed) return;
    }
    await clearAllOfflineData().catch(() => undefined);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/login");
    router.refresh();
  }

  const mobileNavItems = NAV_ITEMS.filter((item) => !item.desktopOnly);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* Barra superior compacta no Mobile (< md, otimizada para < 667px) */}
      <div className="md:hidden sticky top-0 z-30 bg-slate-900 text-slate-100 px-3 py-2 flex items-center justify-between gap-2 border-b border-slate-800">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-indigo-400 font-semibold leading-tight">
            Minha Prova
          </div>
          <div className="text-xs font-bold truncate">Painel do Professor</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isAdmin ? (
            <Link
              href="/admin"
              className={`min-h-[44px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                pathname.startsWith("/admin")
                  ? "bg-amber-500 text-slate-950"
                  : "text-amber-300 hover:bg-slate-800"
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>ADM</span>
            </Link>
          ) : null}
          <Link
            href="/so-gabarito"
            className={`min-h-[44px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
              pathname.startsWith("/so-gabarito")
                ? "bg-indigo-600 text-white"
                : "text-slate-200 hover:bg-slate-800"
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Gabarito</span>
          </Link>
          <Link
            href="/resultado"
            target="_blank"
            className="min-h-[44px] px-2.5 rounded-lg text-indigo-300 hover:bg-slate-800 inline-flex items-center gap-1 text-[11px] font-semibold"
            aria-label="Portal do Aluno"
            title="Portal do Aluno"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Portal</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="min-h-[44px] px-2.5 rounded-lg text-slate-300 hover:bg-red-950/60 hover:text-red-300 inline-flex items-center gap-1 text-[11px] font-semibold"
            aria-label="Sair do Painel"
            title="Sair do Painel"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      {/* Sidebar Desktop (>= md) */}
      <aside className="hidden md:flex md:w-64 md:sticky md:top-0 md:h-screen bg-slate-900 text-slate-100 flex-col shrink-0">
        <div className="p-5 border-b border-slate-800">
          <div className="text-xs uppercase tracking-widest text-indigo-400 font-semibold">
            Painel do Professor
          </div>
          <h1 className="text-lg font-bold tracking-tight mt-0.5">
            Minha Prova Minha Vida
          </h1>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.showQueueBadge && pendingCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-bold">
                    {pendingCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
          {isAdmin ? (
            <Link
              href="/admin"
              className={`flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                pathname === "/admin" || pathname.startsWith("/admin/")
                  ? "bg-amber-500 text-slate-950"
                  : "text-amber-300 hover:bg-slate-800 hover:text-amber-200"
              }`}
            >
              <span className="flex items-center gap-3">
                <Shield className="w-4 h-4 shrink-0" />
                Administração
              </span>
            </Link>
          ) : null}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-1.5">
          <Link
            href="/resultado"
            target="_blank"
            className="flex items-center justify-between px-3 min-h-[40px] rounded-lg text-xs font-medium text-indigo-300 hover:bg-slate-800"
          >
            <span>Portal do Aluno</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full flex items-center gap-2.5 px-3 min-h-[40px] rounded-lg text-xs font-medium text-slate-300 hover:bg-red-950/60 hover:text-red-300 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sair do Painel
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 pb-20 md:pb-6">
        <header className="bg-white border-b border-slate-200 px-3 sm:px-6 py-3 sm:py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0 w-full sm:w-auto sm:flex-1">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 break-words">{title}</h2>
            {subtitle ? <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
        </header>
        <div className="p-3 sm:p-6 max-w-7xl mx-auto">{children}</div>
      </main>

      {/* Barra de navegacao inferior fixa no Mobile (< md, ergonomica em < 667px) */}
      <nav
        aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-900 text-slate-300 border-t border-slate-800 pb-[env(safe-area-inset-bottom)] flex items-stretch"
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex-1 min-w-0 min-h-[54px] flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold transition-colors ${
                active ? "text-white bg-indigo-600/25 border-t-2 border-indigo-400" : "text-slate-300"
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? "text-indigo-300" : ""}`} />
              <span className="truncate max-w-full">{item.mobileLabel}</span>
              {item.showQueueBadge && pendingCount > 0 ? (
                <span className="absolute top-1.5 right-2 px-1 rounded-full bg-amber-400 text-slate-950 text-[9px] font-bold leading-tight">
                  {pendingCount}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
