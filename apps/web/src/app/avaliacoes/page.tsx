"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Plus, ArrowRight, Trash2 } from "lucide-react";
import { LAYOUT_PRESETS, type LayoutPresetId } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { removeJobPacks } from "@/lib/offlineDb";
import type { ExamDTO, PrintJobDTO } from "@/lib/types";

type JobWithCount = PrintJobDTO & { submissionCount: number; pendingReviewCount?: number };

export default function AvaliacoesPage() {
  const router = useRouter();
  const [exams, setExams] = useState<ExamDTO[]>([]);
  const [answerSheetJobs, setAnswerSheetJobs] = useState<JobWithCount[]>([]);
  const [scope, setScope] = useState<"all" | "mine" | "group" | "answer_sheet">("all");
  const [inviteCode, setInviteCode] = useState("");
  const [joinMsg, setJoinMsg] = useState("");
  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState<LayoutPresetId>("ultra_compact");
  const [creating, setCreating] = useState(false);
  const [deleteExamModal, setDeleteExamModal] = useState<ExamDTO | null>(null);
  const [deletingExam, setDeletingExam] = useState(false);

  async function loadExams(nextScope = scope) {
    const examScope = nextScope === "answer_sheet" ? "all" : nextScope;
    const [exRes, jobsRes] = await Promise.all([
      nextScope === "answer_sheet" ? Promise.resolve(null) : fetch(`/api/exams?scope=${examScope}`),
      nextScope === "all" || nextScope === "answer_sheet"
        ? fetch("/api/jobs")
        : Promise.resolve(null),
    ]);

    if (nextScope === "answer_sheet") {
      setExams([]);
    } else if (exRes?.ok) {
      const data = (await exRes.json()) as { exams: ExamDTO[] };
      setExams(data.exams);
    }

    if (jobsRes?.ok) {
      const jobsData = (await jobsRes.json()) as { jobs: JobWithCount[] };
      setAnswerSheetJobs((jobsData.jobs || []).filter((j) => j.isAnswerSheetOnly));
    } else if (nextScope === "mine" || nextScope === "group") {
      setAnswerSheetJobs([]);
    }
  }

  useEffect(() => {
    void loadExams(scope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  async function handleJoinGroup(e: React.FormEvent) {
    e.preventDefault();
    setJoinMsg("");
    if (!inviteCode.trim()) return;
    const res = await fetch("/api/exams/join-group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inviteCode: inviteCode.trim() }),
    });
    const data = (await res.json()) as { group?: { examId: string }; error?: string };
    if (!res.ok) {
      setJoinMsg(data.error || "Código inválido.");
      return;
    }
    setInviteCode("");
    setJoinMsg("Você entrou no grupo da prova!");
    await loadExams("all");
    setScope("all");
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), preset }),
      });
      if (res.ok) {
        const data = (await res.json()) as { exam: ExamDTO };
        router.push(`/avaliacoes/${data.exam.id}`);
      }
    } finally {
      setCreating(false);
    }
  }

  async function executeDeleteExam(exam: ExamDTO, deleteJobs: boolean) {
    setDeletingExam(true);
    try {
      const url = deleteJobs ? `/api/exams/${exam.id}?deleteJobs=true` : `/api/exams/${exam.id}`;
      const res = await fetch(url, { method: "DELETE" });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { deletedJobIds?: string[] };
        if (Array.isArray(data.deletedJobIds) && data.deletedJobIds.length > 0) {
          await removeJobPacks(data.deletedJobIds).catch(() => undefined);
        }
        setDeleteExamModal(null);
        await loadExams();
      }
    } finally {
      setDeletingExam(false);
    }
  }

  async function handleDeleteExam(exam: ExamDTO) {
    if ((exam.printJobCount ?? 0) > 0) {
      setDeleteExamModal(exam);
      return;
    }
    if (!confirm(`Excluir a prova "${exam.title}"?`)) {
      return;
    }
    await executeDeleteExam(exam, false);
  }

  async function handleDeleteJob(id: string, jobTitle: string) {
    if (!confirm(`Excluir o lote Só Gabarito "${jobTitle}" e todas as suas correções?`)) {
      return;
    }
    const res = await fetch(`/api/jobs/${id}`, { method: "DELETE" });
    if (res.ok) {
      await removeJobPacks([id]).catch(() => undefined);
      await loadExams();
    }
  }

  return (
    <TeacherShell
      title="Avaliações"
      subtitle="Monte suas provas com controle automático de notas, embaralhamento e 5 modos de impressão em PDF."
    >
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-xl border border-slate-200 p-4 mb-6 flex flex-wrap items-end gap-3"
      >
        <div className="w-full sm:flex-1 sm:min-w-[220px]">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Título da Nova Avaliação
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Prova Bimestral de Cálculo I"
            className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="w-full sm:w-auto">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Modo de Impressão Inicial
          </label>
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as LayoutPresetId)}
            className="w-full sm:w-auto min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            {Object.values(LAYOUT_PRESETS).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          disabled={creating}
          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          Criar e Montar
        </button>
      </form>

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "all", label: "Todas" },
              { id: "mine", label: "Minhas Provas" },
              { id: "group", label: "Em Grupo" },
              { id: "answer_sheet", label: "Só Gabarito" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold border ${
                scope === item.id
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <form onSubmit={handleJoinGroup} className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input
            type="text"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="Código do grupo (ex: GRP-AB12CD)"
            className="min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-xs w-full sm:w-64"
          />
          <button
            type="submit"
            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Entrar em Grupo
          </button>
          {joinMsg ? <span className="text-xs text-indigo-700 font-medium">{joinMsg}</span> : null}
        </form>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {scope !== "answer_sheet"
          ? exams.map((exam) => {
              const totalSum = exam.items.reduce((acc, it) => acc + Number(it.points), 0);
              return (
                <div
                  key={exam.id}
                  className="bg-white rounded-xl border border-slate-200 p-5 hover:border-indigo-400 transition-colors flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/avaliacoes/${exam.id}`} className="flex items-center gap-2 hover:underline">
                        <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                        <h3 className="font-bold text-slate-900">{exam.title}</h3>
                      </Link>
                      <div className="flex items-center gap-1.5">
                        {exam.isSharedGroup ? (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                            Grupo
                          </span>
                        ) : null}
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {LAYOUT_PRESETS[exam.layoutConfig.preset]?.label || exam.layoutConfig.preset}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 mt-2">
                      {exam.items.length} questões · Total: {totalSum.toFixed(2)} pts · Alvo:{" "}
                      {exam.targetTotalScore.toFixed(2)} pts · Papel: {exam.layoutConfig.paperSize.toUpperCase()}
                      {(exam.printJobCount ?? 0) > 0
                        ? ` · ${exam.printJobCount} ${exam.printJobCount === 1 ? "lote impresso" : "lotes impressos"}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => void handleDeleteExam(exam)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 px-3 py-2 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                      Excluir
                    </button>
                    <Link
                      href={`/avaliacoes/${exam.id}`}
                      className="min-h-[44px] inline-flex items-center px-2 text-xs font-semibold text-indigo-600 hover:underline"
                    >
                      Abrir Montador <ArrowRight className="w-3.5 h-3.5 ml-1" />
                    </Link>
                  </div>
                </div>
              );
            })
          : null}

        {(scope === "all" || scope === "answer_sheet")
          ? answerSheetJobs.map((job) => (
              <div
                key={`sg-${job.id}`}
                className="bg-white rounded-xl border border-slate-200 p-5 hover:border-emerald-400 transition-colors flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/correcoes/${job.id}`} className="flex items-center gap-2 hover:underline min-w-0">
                      <FileText className="w-5 h-5 text-emerald-600 shrink-0" />
                      <h3 className="font-bold text-slate-900 break-words">{job.title}</h3>
                    </Link>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">
                        Só Gabarito
                      </span>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                        {job.publicJobCode}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    {job.totalVariations} {job.totalVariations === 1 ? "modelo" : "modelos"} ·{" "}
                    {job.submissionCount}{" "}
                    {job.submissionCount === 1 ? "folha corrigida" : "folhas corrigidas"} · Papel:{" "}
                    {(job.frozenLayout?.paperSize || "a4").toUpperCase()}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => void handleDeleteJob(job.id, job.title)}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 px-3 py-2 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                    Excluir
                  </button>
                  <Link
                    href={`/correcoes/${job.id}`}
                    className="min-h-[44px] inline-flex items-center px-2 text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    Abrir Correções <ArrowRight className="w-3.5 h-3.5 ml-1" />
                  </Link>
                </div>
              </div>
            ))
          : null}
      </div>

      {(scope === "answer_sheet" && answerSheetJobs.length === 0) ||
      (scope === "all" && exams.length === 0 && answerSheetJobs.length === 0) ||
      ((scope === "mine" || scope === "group") && exams.length === 0) ? (
        <div className="mt-4 bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500 space-y-3">
          <p>
            {scope === "answer_sheet"
              ? "Nenhum cartão-resposta Só Gabarito gerado ainda."
              : "Nenhuma avaliação encontrada neste filtro."}
          </p>
          {scope === "answer_sheet" ? (
            <Link
              href="/so-gabarito"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Criar em Só Gabarito
              <ArrowRight className="w-4 h-4" />
            </Link>
          ) : null}
        </div>
      ) : null}
      {deleteExamModal ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-exam-modal-title"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="space-y-1.5">
              <h3 id="delete-exam-modal-title" className="text-base font-bold text-slate-900">
                Excluir avaliação com lotes impressos
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                A avaliação <strong className="text-slate-900">{deleteExamModal.title}</strong> possui{" "}
                <strong className="text-slate-900">
                  {deleteExamModal.printJobCount}{" "}
                  {deleteExamModal.printJobCount === 1 ? "lote impresso" : "lotes impressos"}
                </strong>
                . Escolha o que deseja remover:
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={deletingExam}
                onClick={() => void executeDeleteExam(deleteExamModal, false)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold text-left disabled:opacity-50"
              >
                Excluir só o modelo da prova (manter lotes e notas)
              </button>
              <button
                type="button"
                disabled={deletingExam}
                onClick={() => void executeDeleteExam(deleteExamModal, true)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold text-left disabled:opacity-50"
              >
                {deletingExam
                  ? "Excluindo..."
                  : "Excluir prova + todos os lotes e correções dela"}
              </button>
              <button
                type="button"
                disabled={deletingExam}
                onClick={() => setDeleteExamModal(null)}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </TeacherShell>
  );
}
