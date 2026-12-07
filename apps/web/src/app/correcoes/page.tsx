"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck } from "lucide-react";
import type { ReleaseLevel } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import type { PrintJobDTO } from "@/lib/types";

const RELEASE_BADGE: Record<ReleaseLevel, { label: string; cls: string }> = {
  private: { label: "Privado", cls: "bg-slate-100 text-slate-700" },
  score_only: { label: "Só Nota", cls: "bg-amber-100 text-amber-800" },
  score_and_key: { label: "Nota + Gabarito", cls: "bg-emerald-100 text-emerald-800" },
  public_key: { label: "Gabarito Público", cls: "bg-indigo-100 text-indigo-800" },
};

export default function CorrecoesPage() {
  const [jobs, setJobs] = useState<Array<PrintJobDTO & { submissionCount: number }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void fetch("/api/jobs")
      .then((r) => (r.ok ? r.json() : { jobs: [] }))
      .then((d: { jobs: Array<PrintJobDTO & { submissionCount: number }> }) => setJobs(d.jobs))
      .finally(() => setLoading(false));
  }, []);

  return (
    <TeacherShell
      title="Correções e Liberação de Resultados"
      subtitle="Envie fotos de cartões-resposta, identifique alunos, lance notas discursivas, baixe planilhas e libere notas."
    >
      {loading ? (
        <div className="text-sm text-slate-500">Carregando provas aplicadas...</div>
      ) : jobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Nenhuma prova impressa ainda. Gere uma prova em Avaliações ou cartões em Só Gabarito.
        </div>
      ) : (
        <div className="grid gap-3">
          {jobs.map((job) => {
            const badge = RELEASE_BADGE[job.releaseLevel];
            return (
              <Link
                key={job.id}
                href={`/correcoes/${job.id}`}
                className="bg-white rounded-xl border border-slate-200 p-5 hover:border-indigo-400 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <ClipboardCheck className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white shrink-0">
                        {job.publicJobCode}
                      </span>
                      <h3 className="font-bold text-slate-900 break-words">{job.title}</h3>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {job.totalVariations}{" "}
                      {job.totalVariations === 1 ? "modelo" : "modelos"} · {job.submissionCount}{" "}
                      {job.submissionCount === 1 ? "folha corrigida" : "folhas corrigidas"} ·{" "}
                      {job.isAnswerSheetOnly ? "Só Gabarito" : "Prova Completa"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </TeacherShell>
  );
}
