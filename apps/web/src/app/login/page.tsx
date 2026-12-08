"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { Lock, ShieldCheck } from "lucide-react";

type AuthTab = "login" | "register";

function GoogleIcon() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<AuthTab>("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const errParam = params.get("error");
    const emailParam = params.get("email");
    if (errParam === "unauthorized_email") {
      setError(
        emailParam
          ? `O e-mail ${emailParam} não está autorizado. Use sua conta @enova.educacao.ba.gov.br ou solicite liberação ao administrador.`
          : "Este e-mail não está autorizado. Use sua conta @enova.educacao.ba.gov.br ou solicite liberação ao administrador.",
      );
    } else if (errParam === "oauth") {
      setError("Não foi possível concluir o login com o Google. Tente novamente.");
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const endpoint = tab === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        tab === "login" ? { email, password } : { email, password, displayName };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || (tab === "login" ? "Falha ao entrar." : "Falha ao criar conta."));
        return;
      }
      router.push("/avaliacoes");
      router.refresh();
    } catch {
      setError("Erro de conexão ao autenticar.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError("");
    setInfo("");
    if (!supabaseConfigured) {
      setInfo(
        "O login com Google fica ativo no ambiente de produção com Supabase configurado. Neste ambiente local, use o formulário abaixo.",
      );
      return;
    }
    setLoading(true);
    try {
      const supabase = createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      );
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (oauthErr) {
        setError(oauthErr.message);
        setLoading(false);
      }
    } catch {
      setError("Não foi possível iniciar o login com o Google.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 p-3 sm:p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-5 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Minha Prova Minha Vida</h1>
            <p className="text-xs text-slate-500">Painel do Professor — Acesso Institucional</p>
          </div>
        </div>

        {supabaseConfigured ? (
          <div className="space-y-4">
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogleLogin()}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-3 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-900 font-semibold px-4 py-3 rounded-xl text-sm shadow-sm transition-colors"
            >
              <GoogleIcon />
              <span>{loading ? "Redirecionando..." : "Entrar com o Google"}</span>
            </button>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Acesso protegido pelo Google</span>
              </div>
              <p className="leading-relaxed">
                Liberado para contas institucionais{" "}
                <span className="font-semibold text-slate-800">@enova.educacao.ba.gov.br</span> ou
                e-mails autorizados pela administração.
              </p>
              <p className="text-[11px] text-slate-500">
                Não é necessário criar nem recuperar senha neste site — sua segurança é gerenciada
                diretamente pela sua conta Google.
              </p>
            </div>

            {error ? (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs leading-relaxed">
                {error}
              </div>
            ) : null}
            {info ? (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs leading-relaxed">
                {info}
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: "login", label: "Entrar" },
                  { id: "register", label: "Criar Conta" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setError("");
                    setInfo("");
                  }}
                  className={`min-h-[44px] py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    tab === item.id
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {tab === "register" ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nome do Professor
                  </label>
                  <input
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex: Prof. Ana Paula"
                    className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              ) : null}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="professor@enova.educacao.ba.gov.br"
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Senha</label>
                <input
                  type="password"
                  required
                  autoComplete={tab === "login" ? "current-password" : "new-password"}
                  minLength={tab === "register" ? 6 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === "register" ? "Mínimo 6 caracteres" : "Sua senha"}
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              {error ? (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                  {error}
                </div>
              ) : null}
              {info ? (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                  {info}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
              >
                {loading
                  ? "Processando..."
                  : tab === "login"
                    ? "Entrar no Painel"
                    : "Criar Conta Local"}
              </button>
            </form>

            <div className="pt-3 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => void handleGoogleLogin()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold py-2.5 rounded-lg text-sm transition-colors"
              >
                <GoogleIcon />
                <span>Entrar com o Google</span>
              </button>
              <p className="text-[11px] text-slate-500 text-center">
                Modo de desenvolvimento local — em produção o acesso é exclusivo via Google.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
