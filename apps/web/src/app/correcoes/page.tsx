"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Search, Trash2 } from "lucide-react";
import type { ReleaseLevel } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { removeJobPacks } from "@/lib/offlineDb";
import type { PrintJobDTO } from "@/lib/types";

type JobListItem = PrintJobDTO & {
  submissionCount: number;
  pendingReviewCount?: number;
};

const RELEASE_BADGE: Record<ReleaseLevel, { label: string; cls: string }> = {
  private: { label: "Privado", cls: "bg-slate-100 text-slate-700" },
  score_only: { label: "Só Nota", cls: "bg-amber-100 text-amber-800" },
  score_and_key: { label: "Nota + Gabarito", cls: "bg-emerald-100 text-emerald-800" },
  public_key: { label: "Gabarito Público", cls: "bg-indigo-100 text-indigo-800" },
};

export default function CorrecoesPage() {
  const [jobs, setJobs] = useState<JobListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "pending" | "full_exam" | "answer_sheet">("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function loadJobs() {
    const res = await fetch("/api/jobs");
    if (res.ok) {
      const d = (await res.json()) as { jobs: JobListItem[] };
      setJobs(d.jobs || []);
    }
  }

  useEffect(() => {
    void loadJobs().finally(() => setLoading(false));
  }, []);

  async function handleConfirmDelete(jobId: string) {
    setDeletingId(jobId);
    try {
      const res = await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
      if (res.ok) {
        await removeJobPacks([jobId]).catch(() => undefined);
        setJobs((prev) => prev.filter((j) => j.id !== jobId));
        setConfirmDeleteId(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return jobs.filter((job) => {
      if (filterMode === "pending" && (job.pendingReviewCount ?? 0) === 0) return false;
      if (filterMode === "full_exam" && job.isAnswerSheetOnly) return false;
      if (filterMode === "answer_sheet" && !job.isAnswerSheetOnly) return false;
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.publicJobCode.toLowerCase().includes(q)
      );
    });
  }, [jobs, searchTerm, filterMode]);

  return (
    <TeacherShell
      title="Correções e Liberação de Resultados"
      subtitle="Envie fotos de cartões-resposta, identifique alunos, lance notas discursivas, baixe planilhas e libere notas."
    >
      {!loading && jobs.length > 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por título ou código (ex: MP-...)"
              className="w-full min-h-[44px] border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "all", label: "Todos" },
                { id: "pending", label: "Com Pendências" },
                { id: "full_exam", label: "Prova Completa" },
                { id: "answer_sheet", label: "Só Gabarito" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold border ${
                  filterMode === opt.id
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="text-sm text-slate-500">Carregando provas aplicadas...</div>
      ) : jobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Nenhuma prova impressa ainda. Gere uma prova em Avaliações ou cartões em Só Gabarito.
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Nenhum lote encontrado com o filtro ou busca informados.
        </div>
      ) : (
        <div className="grid gap-3">
          {filteredJobs.map((job) => {
            const badge = RELEASE_BADGE[job.releaseLevel];
            const pendingCount = job.pendingReviewCount ?? 0;
            const totalVars = Math.max(1, job.totalVariations);
            const pct = Math.min(100, Math.round((job.submissionCount / totalVars) * 100));
            const confirmingDelete = confirmDeleteId === job.id;

            return (
              <div
                key={job.id}
                className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 hover:border-indigo-300 transition-colors space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <Link href={`/correcoes/${job.id}`} className="flex items-start gap-3 min-w-0 flex-1 group">
                    <ClipboardCheck className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white shrink-0">
                          {job.publicJobCode}
                        </span>
                        <h3 className="font-bold text-slate-900 break-words group-hover:underline">
                          {job.title}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {job.totalVariations}{" "}
                        {job.totalVariations === 1 ? "modelo" : "modelos"} · {job.submissionCount}{" "}
                        {job.submissionCount === 1 ? "folha corrigida" : "folhas corrigidas"} ·{" "}
                        {job.isAnswerSheetOnly ? "Só Gabarito" : "Prova Completa"}
                      </p>
                    </div>
                  </Link>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {pendingCount > 0 ? (
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                        {pendingCount} para conferir
                      </span>
                    ) : null}
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Progresso das correções</span>
                    <span className="font-mono font-semibold text-slate-700">
                      {job.submissionCount} / {job.totalVariations} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  {confirmingDelete ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingId === job.id}
                        onClick={() => void handleConfirmDelete(job.id)}
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {deletingId === job.id ? "Excluindo..." : "Confirmar exclusão"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(job.id)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      Excluir
                    </button>
                  )}

                  <Link
                    href={`/correcoes/${job.id}`}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    Abrir Correções
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </TeacherShell>
  );
}
