"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ClipboardCheck,
  Eye,
  FileText,
  MailPlus,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { removeJobPacks } from "@/lib/offlineDb";
import type {
  AdminTeacherSummaryDTO,
  AllowedTeacherExceptionDTO,
  ExamDTO,
  GradingSubmissionDTO,
  PrintJobDTO,
  PrintVariationDTO,
} from "@/lib/types";

interface AdminExamRow {
  id: string;
  ownerEmail: string;
  title: string;
  itemsCount: number;
  targetTotalScore: number;
  paperSize: string;
  preset: string;
  printJobCount: number;
  createdAt: string;
  updatedAt: string;
}

type AdminJobRow = PrintJobDTO & {
  submissionCount: number;
  pendingReviewCount: number;
};

interface AdminOverviewData {
  allowedDomains: string[];
  adminEmails: string[];
  exceptions: AllowedTeacherExceptionDTO[];
  teachers: AdminTeacherSummaryDTO[];
  exams: AdminExamRow[];
  jobs: AdminJobRow[];
}

export default function AdminPage() {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [tab, setTab] = useState<"exceptions" | "exams" | "jobs">("exceptions");
  const [search, setSearch] = useState("");

  const [newEmail, setNewEmail] = useState("");
  const [newNote, setNewNote] = useState("");
  const [savingException, setSavingException] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const [viewingExam, setViewingExam] = useState<ExamDTO | null>(null);
  const [viewingJob, setViewingJob] = useState<{
    job: PrintJobDTO;
    variations: PrintVariationDTO[];
    submissions: GradingSubmissionDTO[];
  } | null>(null);
  const [deleteExamTarget, setDeleteExamTarget] = useState<AdminExamRow | null>(null);
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 403 || res.status === 401) {
        setForbidden(true);
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as AdminOverviewData;
        setData(json);
        setForbidden(false);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function handleAddException(e: React.FormEvent) {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setSavingException(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/exceptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newEmail.trim(), note: newNote.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "err", text: json.error || "Não foi possível liberar o e-mail." });
        return;
      }
      setNewEmail("");
      setNewNote("");
      setFeedback({ tone: "ok", text: "E-mail liberado com sucesso!" });
      await loadOverview();
    } finally {
      setSavingException(false);
    }
  }

  async function handleRevokeException(email: string) {
    setBusyId(email);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/exceptions?email=${encodeURIComponent(email)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setFeedback({ tone: "ok", text: `Liberação revogada para ${email}.` });
        await loadOverview();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleViewExam(id: string) {
    const res = await fetch(`/api/admin/exams/${id}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { exam: ExamDTO };
      setViewingExam(json.exam);
    }
  }

  async function handleViewJob(jobId: string) {
    const res = await fetch(`/api/admin/jobs/${jobId}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as {
        job: PrintJobDTO;
        variations: PrintVariationDTO[];
        submissions: GradingSubmissionDTO[];
      };
      setViewingJob(json);
    }
  }

  async function handleDeleteExam(exam: AdminExamRow, deleteJobs: boolean) {
    setBusyId(exam.id);
    setFeedback(null);
    try {
      const url = deleteJobs
        ? `/api/admin/exams/${exam.id}?deleteJobs=true`
        : `/api/admin/exams/${exam.id}`;
      const res = await fetch(url, { method: "DELETE" });
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { deletedJobIds?: string[] };
        if (Array.isArray(json.deletedJobIds) && json.deletedJobIds.length > 0) {
          await removeJobPacks(json.deletedJobIds).catch(() => undefined);
        }
        setDeleteExamTarget(null);
        setFeedback({ tone: "ok", text: `Avaliação "${exam.title}" excluída.` });
        await loadOverview();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteJob(jobId: string) {
    setBusyId(jobId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/jobs/${jobId}`, { method: "DELETE" });
      if (res.ok) {
        await removeJobPacks([jobId]).catch(() => undefined);
        setConfirmDeleteJobId(null);
        setFeedback({ tone: "ok", text: "Lote excluído com sucesso." });
        await loadOverview();
      }
    } finally {
      setBusyId(null);
    }
  }

  const filteredExams = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.exams ?? [];
    if (!q) return list;
    return list.filter(
      (e) => e.title.toLowerCase().includes(q) || e.ownerEmail.toLowerCase().includes(q),
    );
  }, [data?.exams, search]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.jobs ?? [];
    if (!q) return list;
    return list.filter(
      (j) =>
        j.title.toLowerCase().includes(q) ||
        j.publicJobCode.toLowerCase().includes(q) ||
        j.ownerEmail.toLowerCase().includes(q),
    );
  }, [data?.jobs, search]);

  if (forbidden) {
    return (
      <TeacherShell
        title="Administração"
        subtitle="Área exclusiva para administradores da plataforma."
      >
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3 max-w-lg mx-auto">
          <Shield className="w-10 h-10 text-amber-500 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">Acesso restrito ao administrador</h2>
          <p className="text-xs text-slate-600">
            Esta conta não tem permissão de administração. Volte para o seu painel de avaliações.
          </p>
          <Link
            href="/avaliacoes"
            className="min-h-[44px] inline-flex items-center px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
          >
            Voltar para Avaliações
          </Link>
        </div>
      </TeacherShell>
    );
  }

  return (
    <TeacherShell
      title="Administração"
      subtitle="Controle de acesso institucional, liberação de e-mails de exceção e gestão global de provas e lotes."
    >
      {loading && !data ? (
        <div className="text-sm text-slate-500">Carregando painel administrativo...</div>
      ) : data ? (
        <div className="space-y-5">
          {/* Resumo */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Professores</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{data.teachers.length}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Exceções</div>
              <div className="text-2xl font-extrabold text-indigo-700 mt-1">
                {data.exceptions.length}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Avaliações</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">{data.exams.length}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Lotes</div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1">{data.jobs.length}</div>
            </div>
          </div>

          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>Domínio institucional liberado automaticamente:</strong>{" "}
              {data.allowedDomains.map((d) => `@${d}`).join(", ")}
            </div>
          </div>

          {feedback ? (
            <div
              className={`p-3 rounded-xl border text-xs font-medium ${
                feedback.tone === "ok"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-800"
              }`}
            >
              {feedback.text}
            </div>
          ) : null}

          {/* Abas */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "exceptions", label: `E-mails Liberados (${data.exceptions.length})`, icon: Users },
                { id: "exams", label: `Avaliações (${data.exams.length})`, icon: FileText },
                { id: "jobs", label: `Lotes e Correções (${data.jobs.length})`, icon: ClipboardCheck },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setSearch("");
                  }}
                  className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-2 ${
                    tab === item.id
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {tab === "exceptions" ? (
            <div className="space-y-5">
              <form
                onSubmit={handleAddException}
                className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3"
              >
                <div className="w-full sm:flex-1 sm:min-w-[220px]">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Liberar e-mail de exceção (fora de @enova.educacao.ba.gov.br)
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="professor.convidado@gmail.com"
                    className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div className="w-full sm:w-64">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Observação (opcional)
                  </label>
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="Ex: Professor substituto"
                    className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingException}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <MailPlus className="w-4 h-4" />
                  {savingException ? "Liberando..." : "Liberar E-mail"}
                </button>
              </form>

              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">E-mails liberados por exceção</h3>
                {data.exceptions.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhuma exceção cadastrada. Apenas contas do domínio institucional e administradores podem entrar.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.exceptions.map((exc) => (
                      <div
                        key={exc.email}
                        className="rounded-lg border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 break-all">
                            {exc.email}
                          </div>
                          <div className="text-xs text-slate-500">
                            {exc.note ? `${exc.note} · ` : ""}
                            Liberado por {exc.addedBy}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === exc.email}
                          onClick={() => void handleRevokeException(exc.email)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                          Revogar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Professores ativos na plataforma</h3>
                {data.teachers.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum professor registrado ainda.</p>
                ) : (
                  <div className="space-y-2">
                    {data.teachers.map((t) => (
                      <div
                        key={t.email}
                        className="rounded-lg border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 break-all">
                              {t.displayName}
                            </span>
                            {t.isAdmin ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                ADM
                              </span>
                            ) : null}
                            {t.isException ? (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                                Exceção
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs text-slate-500 break-all">{t.email}</div>
                        </div>
                        <div className="text-xs text-slate-600 font-medium">
                          {t.examCount} {t.examCount === 1 ? "avaliação" : "avaliações"} · {t.jobCount}{" "}
                          {t.jobCount === 1 ? "lote" : "lotes"}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {tab === "exams" ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar por título da avaliação ou e-mail do professor..."
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs bg-white"
                />
              </div>

              {filteredExams.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                  Nenhuma avaliação encontrada.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredExams.map((exam) => (
                    <div
                      key={exam.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold text-slate-900 text-sm break-words">
                          {exam.title}
                        </h3>
                        <p className="text-xs text-indigo-700 font-medium break-all">
                          Professor: {exam.ownerEmail}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {exam.itemsCount} questões · Alvo: {exam.targetTotalScore.toFixed(2)} pts ·{" "}
                          {exam.printJobCount}{" "}
                          {exam.printJobCount === 1 ? "lote impresso" : "lotes impressos"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleViewExam(exam.id)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="w-4 h-4" />
                          Visualizar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteExamTarget(exam)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                          Excluir
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {tab === "jobs" ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar por código (MP-/SG-), título ou e-mail do professor..."
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-xs bg-white"
                />
              </div>

              {filteredJobs.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
                  Nenhum lote encontrado.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredJobs.map((job) => (
                    <div
                      key={job.id}
                      className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-900 text-white">
                            {job.publicJobCode}
                          </span>
                          <h3 className="font-bold text-slate-900 text-sm break-words">
                            {job.title}
                          </h3>
                        </div>
                        <p className="text-xs text-indigo-700 font-medium break-all mt-0.5">
                          Professor: {job.ownerEmail}
                        </p>
                        <p className="text-xs text-slate-500">
                          {job.submissionCount} / {job.totalVariations} folhas corrigidas ·{" "}
                          {job.isAnswerSheetOnly ? "Só Gabarito" : "Prova Completa"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleViewJob(job.id)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="w-4 h-4" />
                          Visualizar
                        </button>
                        {confirmDeleteJobId === job.id ? (
                          <>
                            <button
                              type="button"
                              disabled={busyId === job.id}
                              onClick={() => void handleDeleteJob(job.id)}
                              className="min-h-[44px] px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
                            >
                              Confirmar exclusão
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteJobId(null)}
                              className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteJobId(job.id)}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" />
                            Excluir
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Modal de visualização de avaliação */}
      {viewingExam ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 break-words">
                  {viewingExam.title}
                </h3>
                <p className="text-xs text-slate-500 break-all">
                  Professor: {viewingExam.ownerEmail} · {viewingExam.items.length} questões
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingExam(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              {viewingExam.items.length === 0 ? (
                <p className="text-xs text-slate-500">Esta avaliação não possui questões.</p>
              ) : (
                viewingExam.items.map((it, idx) => (
                  <div
                    key={it.id}
                    className="rounded-lg border border-slate-200 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-800">
                      <span>
                        Questão {idx + 1} ({it.question?.type?.toUpperCase() || "ITEM"})
                      </span>
                      <span className="font-mono text-indigo-700">{Number(it.points).toFixed(2)} pts</span>
                    </div>
                    <p className="text-slate-600 whitespace-pre-wrap break-words">
                      {it.question?.stemText || "Sem enunciado textual."}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal de visualização de lote */}
      {viewingJob ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 break-words">
                  {viewingJob.job.publicJobCode} — {viewingJob.job.title}
                </h3>
                <p className="text-xs text-slate-500 break-all">
                  Professor: {viewingJob.job.ownerEmail} · {viewingJob.submissions.length} /{" "}
                  {viewingJob.variations.length} corrigidas
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingJob(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100 text-slate-600"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {viewingJob.submissions.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma folha corrigida neste lote ainda.</p>
              ) : (
                viewingJob.submissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-lg border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900">{sub.variationCode}</div>
                      <div className="text-slate-600">
                        {sub.studentName || "Sem aluno vinculado"}
                        {sub.enrollmentCode ? ` (${sub.enrollmentCode})` : ""}
                      </div>
                    </div>
                    <div className="font-mono font-bold text-emerald-700">
                      {sub.finalScore.toFixed(2)} / {sub.maxScore.toFixed(2)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal de exclusão de avaliação pelo ADM */}
      {deleteExamTarget ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-slate-900">Excluir avaliação (ADM)</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Avaliação <strong className="text-slate-900">{deleteExamTarget.title}</strong> do
                professor <strong className="text-slate-900">{deleteExamTarget.ownerEmail}</strong>.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busyId === deleteExamTarget.id}
                onClick={() => void handleDeleteExam(deleteExamTarget, false)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold text-left disabled:opacity-50"
              >
                Excluir só o modelo da prova (manter lotes e notas)
              </button>
              {deleteExamTarget.printJobCount > 0 ? (
                <button
                  type="button"
                  disabled={busyId === deleteExamTarget.id}
                  onClick={() => void handleDeleteExam(deleteExamTarget, true)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold text-left disabled:opacity-50"
                >
                  Excluir prova + todos os lotes e correções ({deleteExamTarget.printJobCount})
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setDeleteExamTarget(null)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold"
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
