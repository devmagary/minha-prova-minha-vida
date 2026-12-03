"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { Lock } from "lucide-react";

type AuthTab = "login" | "register" | "reset";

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      if (tab === "login") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setError(data.error || "Falha ao entrar.");
          return;
        }
        router.push("/avaliacoes");
        router.refresh();
        return;
      }

      if (tab === "register") {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, displayName }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          needsEmailConfirmation?: boolean;
        };
        if (!res.ok || !data.ok) {
          setError(data.error || "Falha ao criar conta.");
          return;
        }
        if (data.needsEmailConfirmation) {
          setInfo("Conta criada! Verifique seu e-mail para confirmar o cadastro antes de entrar.");
          setTab("login");
          return;
        }
        router.push("/avaliacoes");
        router.refresh();
        return;
      }

      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, newPassword: password || undefined }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Falha ao solicitar recuperação de senha.");
        return;
      }
      setInfo(data.message || "Instruções de recuperação enviadas.");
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
        "Login com Google ativa automaticamente quando NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY estão configurados. No modo local, use Entrar ou Criar Conta acima.",
      );
      return;
    }
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (oauthErr) {
      setError(oauthErr.message);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Minha Prova Minha Vida</h1>
            <p className="text-xs text-slate-500">Painel do Professor — Acesso Gratuito</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg mb-5">
          {(
            [
              { id: "login", label: "Entrar" },
              { id: "register", label: "Criar Conta" },
              { id: "reset", label: "Recuperar" },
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
              className={`py-1.5 rounded-md text-xs font-semibold transition-colors ${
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
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ex: Prof. Ana Paula"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          ) : null}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">E-mail</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="professor@escola.edu.br"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {tab === "reset"
                ? supabaseConfigured
                  ? "Nova senha (opcional)"
                  : "Nova senha (modo local, mín. 6 caracteres)"
                : "Senha"}
            </label>
            <input
              type="password"
              required={tab !== "reset"}
              minLength={tab === "register" ? 6 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                tab === "register"
                  ? "Mínimo 6 caracteres"
                  : tab === "reset"
                    ? "Informe a nova senha no modo local"
                    : "Sua senha"
              }
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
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
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold py-2.5 rounded-lg text-sm transition-colors"
          >
            {loading
              ? "Processando..."
              : tab === "login"
                ? "Entrar no Painel"
                : tab === "register"
                  ? "Criar Conta Gratuita"
                  : "Recuperar Senha"}
          </button>
        </form>

        <div className="mt-4 pt-4 border-t border-slate-200">
          <button
            type="button"
            onClick={() => void handleGoogleLogin()}
            className="w-full border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold py-2.5 rounded-lg text-sm transition-colors"
          >
            Entrar com o Google
          </button>
        </div>
      </div>
    </div>
  );
}
