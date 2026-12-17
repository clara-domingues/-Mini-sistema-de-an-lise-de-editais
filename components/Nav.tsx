"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import BidMasterBrand from "@/components/BidMasterBrand";
import { createClient } from "@/lib/supabase/client";
import { useTheme } from "@/components/ThemeProvider";
import { getTenantId } from "@/lib/tenant";

const SIDEBAR_COLLAPSED_KEY = "bidmaster.sidebar.collapsed";

function lerSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function gravarSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    /* armazenamento indisponível */
  }
}

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const { theme, toggleTheme } = useTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [credits, setCredits] = useState<number | null>(null);

  useEffect(() => {
    setCollapsed(lerSidebarCollapsed());
  }, []);

  useEffect(() => {
    async function loadCredits() {
      try {
        const tenantId = await getTenantId(supabase);
        if (!tenantId) return;

        const { data } = await supabase
          .from("tenant_ai_credits")
          .select("credits_balance")
          .eq("tenant_id", tenantId)
          .single();

        if (data) {
          setCredits(data.credits_balance);
        }
      } catch (err) {
        console.error("Erro ao carregar créditos de IA:", err);
      }
    }

    void loadCredits();

    const handleCreditUsed = () => {
      void loadCredits();
    };

    window.addEventListener("ai_credit_used", handleCreditUsed);

    return () => {
      window.removeEventListener("ai_credit_used", handleCreditUsed);
    };
  }, [supabase]);

  function alternarSidebar() {
    setCollapsed((atual) => {
      const proximo = !atual;
      gravarSidebarCollapsed(proximo);
      return proximo;
    });
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const isActive = (path: string) =>
    path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(path + "/");

  return (
    <aside
      className={`sticky top-0 z-40 flex h-screen shrink-0 flex-col justify-between overflow-y-auto border-r border-transparent bg-brand-navy text-slate-300 transition-all duration-300 dark:border-slate-800 dark:bg-slate-950 ${
        collapsed ? "w-20" : "w-64"
      }`}
    >
      <div className="p-4 space-y-6">
        <div
          className={`flex items-center gap-2 pt-2 ${
            collapsed ? "flex-col" : "justify-between px-1"
          }`}
        >
          <BidMasterBrand
            variant={collapsed ? "mark" : "sidebar"}
            className={collapsed ? undefined : "min-w-0"}
          />

          <button
            type="button"
            onClick={alternarSidebar}
            className="shrink-0 rounded-xl p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
            title={collapsed ? "Expandir menu" : "Recolher menu"}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            aria-expanded={!collapsed}
          >
            <svg
              className={`w-5 h-5 transform transition-transform ${collapsed ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            </svg>
          </button>
        </div>

        {/* WIDGET DE CRÉDITOS DE IA NA BARRA LATERAL */}
        <div className="px-2">
          <div className={`flex items-center ${collapsed ? "justify-center p-2" : "gap-3 p-3"} rounded-xl border border-purple-900/60 bg-purple-950/40 text-purple-300`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-600 text-xs font-bold text-white shadow-sm">
              IA
            </span>
            {!collapsed && (
              <div className="overflow-hidden">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-400">
                  Créditos IA
                </p>
                <p className="text-sm font-extrabold text-white truncate">
                  {credits !== null ? credits.toFixed(0) : "—"}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* MENU PRINCIPAL */}
        <nav className="space-y-1 pt-2">
          {!collapsed && (
            <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Menu Principal
            </p>
          )}

          <Link
            href="/"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
              isActive("/")
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
            title="Visão Geral"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
            </svg>
            {!collapsed && <span>Visão Geral</span>}
          </Link>

          <Link
            href="/oportunidades"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
              isActive("/oportunidades")
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
            title="Oportunidades"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            {!collapsed && <span>Oportunidades</span>}
          </Link>

          <Link
            href="/clientes"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
              isActive("/clientes")
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
            title="Clientes & Órgãos"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
            {!collapsed && <span>Clientes & Órgãos</span>}
          </Link>

          <Link
            href="/catalogo"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
              isActive("/catalogo")
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
            title="Catálogo"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
            </svg>
            {!collapsed && <span>Catálogo</span>}
          </Link>

          <Link
            href="/cct"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
              isActive("/cct")
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
            title="CCT"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            {!collapsed && <span>CCT</span>}
          </Link>

          <Link
            href="/cargos"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
              isActive("/cargos")
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
            title="Cargos & Kits"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
            {!collapsed && <span>Cargos & Kits</span>}
          </Link>
        </nav>
      </div>

      {/* SECÇÃO DE CONTA & MODO ESCURO/CLARO */}
      <div className="p-4 space-y-1 border-t border-slate-800">
        {!collapsed && (
          <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            Conta
          </p>
        )}

        <Link
          href="/perfil"
          className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
            isActive("/perfil")
              ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
              : "text-slate-400 hover:text-white hover:bg-slate-800/60"
          }`}
          title="Empresa"
        >
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5m0 0h4m-4 0V11m0 0V5" />
          </svg>
          {!collapsed && <span>Empresa</span>}
        </Link>

        <Link
          href="/configuracoes"
          className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition ${
            isActive("/configuracoes")
              ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
              : "text-slate-400 hover:text-white hover:bg-slate-800/60"
          }`}
          title="Configurações Pessoais"
        >
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          {!collapsed && <span>Configurações Pessoais</span>}
        </Link>

        {/* Botão de Alternância de Tema (Dark/Light Mode) */}
        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800/60 transition"
          title={theme === "dark" ? "Mudar para Modo Claro" : "Mudar para Modo Escuro"}
        >
          {theme === "dark" ? (
            <svg className="w-4 h-4 shrink-0 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          ) : (
            <svg className="w-4 h-4 shrink-0 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
            </svg>
          )}
          {!collapsed && (
            <span>{theme === "dark" ? "Modo Claro" : "Modo Escuro"}</span>
          )}
        </button>

        {/* Botão de Sair da Conta */}
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-red-400 hover:text-white hover:bg-red-600/20 transition"
          title="Sair da Conta"
        >
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          {!collapsed && <span>Sair da Conta</span>}
        </button>
      </div>
    </aside>
  );
}
