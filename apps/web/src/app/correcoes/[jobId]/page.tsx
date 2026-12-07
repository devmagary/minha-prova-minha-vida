"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Camera, Download, Eye, ShieldCheck, Upload, X } from "lucide-react";
import type { ReleaseLevel } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { getSessionMeta, saveJobPack } from "@/lib/offlineDb";
import {
  fileOrBlobToBytes,
  gradeImageLocal,
  prefetchOfflineSessionAndJobs,
  warmupOmrWorker,
} from "@/lib/omrWasmClient";
import type { GradingSubmissionDTO, PrintJobDTO, PrintVariationDTO, StudentDTO } from "@/lib/types";

export default function JobDetailPage() {
  const params = useParams<{ jobId: string }>();
  const [job, setJob] = useState<PrintJobDTO | null>(null);
  const [variations, setVariations] = useState<PrintVariationDTO[]>([]);
  const [submissions, setSubmissions] = useState<GradingSubmissionDTO[]>([]);
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [releaseLevel, setReleaseLevel] = useState<ReleaseLevel>("private");
  const [releaseAt, setReleaseAt] = useState("");
  const [uploading, setUploading] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [message, setMessage] = useState("");
  const [batchReviewCount, setBatchReviewCount] = useState(0);
  const [reviewFilter, setReviewFilter] = useState<"all" | "pending_review">("all");
  const [auditImage, setAuditImage] = useState<string | null>(null);

  async function loadDetails() {
    const res = await fetch(`/api/jobs/${params.jobId}`);
    if (!res.ok) return;
    const data = (await res.json()) as {
      job: PrintJobDTO;
      variations: PrintVariationDTO[];
      submissions: GradingSubmissionDTO[];
      students: StudentDTO[];
    };
    setJob(data.job);
    setVariations(data.variations);
    setSubmissions(data.submissions);
    setStudents(data.students);
    setReleaseLevel(data.job.releaseLevel);
    setReleaseAt(data.job.releaseAt ? data.job.releaseAt.slice(0, 16) : "");

    // Mantem pacote local em dia para leitura WASM no navegador
    void saveJobPack({
      jobId: data.job.id,
      publicJobCode: data.job.publicJobCode,
      title: data.job.title,
      tfScoringMode: data.job.tfScoringMode,
      isAnswerSheetOnly: data.job.isAnswerSheetOnly,
      totalVariations: data.job.totalVariations,
      students: data.students
        .filter((s) => !s.archived)
        .map((s) => ({
          id: s.id,
          classId: s.classId,
          enrollmentCode: s.enrollmentCode,
          fullName: s.fullName,
        })),
      variations: data.variations.map((v) => {
        const maxScore = Number(v.answerKey.reduce((acc, q) => acc + Number(q.points), 0).toFixed(2));
        const maxObj = Number(
          v.answerKey.filter((q) => q.type !== "open").reduce((acc, q) => acc + Number(q.points), 0).toFixed(2),
        );
        return {
          id: v.id,
          variationCode: v.variationCode,
          variationIndex: v.variationIndex,
          variationPin: v.variationPin ?? null,
          studentId: v.studentId,
          maxScore: maxScore > 0 ? maxScore : 10,
          maxObjectiveScore: maxObj > 0 ? maxObj : maxScore > 0 ? maxScore : 10,
          hasDiscursive: v.answerKey.some((q) => q.type === "open"),
        };
      }),
      cachedAt: new Date().toISOString(),
    });
  }

  useEffect(() => {
    void loadDetails();
    void warmupOmrWorker().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.jobId]);

  async function handleSaveRelease() {
    const isoAt = releaseAt ? new Date(releaseAt).toISOString() : null;
    const res = await fetch(`/api/jobs/${params.jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ releaseLevel, releaseAt: isoAt }),
    });
    if (res.ok) {
      setMessage("Política de liberação atualizada.");
      await loadDetails();
    }
  }

  async function processBatchFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(f.name));
    if (files.length === 0 || !job) return;

    setUploading(true);
    setBatchProgress({ done: 0, total: files.length });
    setMessage("");

    let meta = await getSessionMeta();
    if (!meta?.qrVerificationKey) {
      await prefetchOfflineSessionAndJobs(4).catch(() => undefined);
      meta = await getSessionMeta();
    }

    let okCount = 0;
    let reviewCount = 0;
    const uniqueVariations = new Set<string>();
    const uniqueReviewVariations = new Set<string>();
    const errors: string[] = [];

    try {
      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx]!;
        setBatchProgress({ done: idx, total: files.length });

        const bytes = await fileOrBlobToBytes(file);
        const omr = await gradeImageLocal(bytes, {
          qrHmacSecret: meta?.qrVerificationKey || null,
          tfScoringMode: job.tfScoringMode,
        });

        if (!omr.success || !omr.variationCode) {
          errors.push(`${file.name}: ${omr.warnings[0] || "QR/fiduciais não lidos"}`);
          continue;
        }

        const res = await fetch(`/api/jobs/${params.jobId}/grade-offline`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientSubmissionId: `pc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            variationCode: omr.variationCode,
            qrRaw: omr.qrRaw,
            studentId: omr.student?.id || null,
            studentName: omr.student?.name || null,
            enrollmentCode: omr.student?.code || null,
            objectiveScore: omr.objectiveScore,
            discursiveScore: 0,
            needsReview: omr.needsReview,
            detectedAnswers: omr.questions,
            annotatedImageBase64: omr.annotatedImageBase64,
          }),
        });
        const data = (await res.json()) as { error?: string; submission?: GradingSubmissionDTO };
        if (!res.ok) {
          errors.push(`${file.name}: ${data.error || "Falha ao salvar"}`);
          continue;
        }
        okCount += 1;
        uniqueVariations.add(omr.variationCode);
        if (omr.needsReview) {
          reviewCount += 1;
          uniqueReviewVariations.add(omr.variationCode);
        }
      }

      setBatchProgress({ done: files.length, total: files.length });
      setBatchReviewCount(uniqueReviewVariations.size || reviewCount);
      const uniqueCount = uniqueVariations.size;
      const summaryLine =
        uniqueCount > 0 && uniqueCount < okCount
          ? `${okCount} fotos lidas neste lote (${uniqueCount} ${uniqueCount === 1 ? "folha única atualizada" : "folhas únicas atualizadas"} — fotos repetidas da mesma prova substituem a leitura anterior).`
          : `${okCount} ${okCount === 1 ? "folha processada" : "folhas processadas"} direto no navegador.`;
      const parts = [summaryLine];
      if (uniqueReviewVariations.size > 0) {
        parts.push(
          `${uniqueReviewVariations.size} ${uniqueReviewVariations.size === 1 ? "folha precisa" : "folhas precisam"} conferência.`,
        );
      }
      if (errors.length > 0) parts.push(`Falhas (${errors.length}): ${errors.slice(0, 3).join(" | ")}`);
      setMessage(parts.join(" "));
      await loadDetails();
    } finally {
      setUploading(false);
      setBatchProgress(null);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    e.target.value = "";
    await processBatchFiles(files);
  }

  async function handleBindStudent(submissionId: string, studentId: string) {
    await fetch(`/api/submissions/${submissionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId: studentId || null }),
    });
    await loadDetails();
  }

  async function handleDiscursiveChange(submissionId: string, discursiveScore: number) {
    await fetch(`/api/submissions/${submissionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ discursiveScore, status: "confirmed" }),
    });
    await loadDetails();
  }

  if (!job) {
    return (
      <TeacherShell title="Correção da Prova">
        <div className="text-sm text-slate-500">Carregando correções...</div>
      </TeacherShell>
    );
  }

  const pendingReviewSubmissions = submissions.filter((s) => s.status === "pending_review");
  const visibleSubmissions =
    reviewFilter === "pending_review" ? pendingReviewSubmissions : submissions;

  return (
    <TeacherShell
      title={`${job.publicJobCode} — ${job.title}`}
      subtitle={`${variations.length} ${variations.length === 1 ? "modelo emitido" : "modelos emitidos"} · ${submissions.length} ${submissions.length === 1 ? "corrigida" : "corrigidas"}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/corrigir"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
          >
            <Camera className="w-4 h-4" />
            Câmera
          </Link>
          <a
            href={`/api/jobs/${job.id}/export?format=csv`}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-100"
          >
            <Download className="w-4 h-4" />
            CSV
          </a>
          <a
            href={`/api/jobs/${job.id}/export?format=xlsx`}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            Excel
          </a>
        </div>
      }
    >
      <div className="grid lg:grid-cols-2 gap-5 mb-6">
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
            Controle de Liberação no Portal do Aluno
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nível de Acesso</label>
              <select
                value={releaseLevel}
                onChange={(e) => setReleaseLevel(e.target.value as ReleaseLevel)}
                className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-2 text-sm bg-white"
              >
                <option value="private">1. Privado (Bloqueado)</option>
                <option value="score_only">2. Só Nota (Exige Matrícula/PIN)</option>
                <option value="score_and_key">3. Nota + Gabarito (Exige Matrícula/PIN)</option>
                <option value="public_key">4. Gabarito Oficial Público</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Agendar Liberação (Opcional)
              </label>
              <input
                type="datetime-local"
                value={releaseAt}
                onChange={(e) => setReleaseAt(e.target.value)}
                className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveRelease()}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Salvar Política de Liberação
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files?.length) {
              void processBatchFiles(e.dataTransfer.files);
            }
          }}
          className={`bg-white rounded-xl border-2 border-dashed p-4 sm:p-5 flex flex-col justify-between transition-colors ${
            dragActive ? "border-indigo-500 bg-indigo-50/40" : "border-slate-300"
          }`}
        >
          <div>
            <h3 className="text-sm font-bold text-slate-800 mb-1">
              Correção em Lote no Navegador (1 ou até 50 fotos)
            </h3>
            <p className="text-xs text-slate-500">
              Arraste fotos da turma aqui ou selecione do computador. A leitura acontece direto no seu navegador, sem depender da velocidade da internet.
            </p>
          </div>

          {batchProgress ? (
            <div className="my-3 space-y-1.5">
              <div className="flex justify-between text-xs font-semibold text-indigo-700">
                <span>Processando folhas localmente...</span>
                <span>
                  {batchProgress.done} / {batchProgress.total}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all"
                  style={{
                    width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
              <Upload className="w-4 h-4" />
              {uploading ? "Corrigindo lote..." : "Selecionar Fotos (Lote)"}
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoUpload}
                disabled={uploading}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {message ? (
        <div className="mb-4 p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-medium flex flex-wrap items-center justify-between gap-2">
          <span>{message}</span>
          {batchReviewCount > 0 || pendingReviewSubmissions.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setReviewFilter("pending_review");
                document.getElementById("submissions-list")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="min-h-[44px] px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shrink-0"
            >
              Ver folhas para conferir ({pendingReviewSubmissions.length})
            </button>
          ) : null}
        </div>
      ) : null}

      <div id="submissions-list" className="bg-white rounded-xl border border-slate-200 p-3.5 mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-700">
          Folhas corrigidas neste lote ({submissions.length})
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReviewFilter("all")}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              reviewFilter === "all"
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-700 border-slate-300"
            }`}
          >
            Todas ({submissions.length})
          </button>
          <button
            type="button"
            onClick={() => setReviewFilter("pending_review")}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              reviewFilter === "pending_review"
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-white text-amber-800 border-amber-300"
            }`}
          >
            Precisam Conferência ({pendingReviewSubmissions.length})
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
          Códigos Individuais dos Alunos ({variations.length})
        </h3>
        <div className="flex flex-wrap gap-2">
          {variations.map((v) => (
            <div
              key={v.id}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs flex items-center gap-2"
            >
              <span className="font-mono font-bold text-slate-800">{v.variationCode}</span>
              <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                {v.variationPin || "—"}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Cards empilhados para mobile (< md) */}
      <div className="md:hidden space-y-3">
        {visibleSubmissions.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
            {reviewFilter === "pending_review"
              ? "Nenhuma folha pendente de conferência."
              : "Nenhuma folha corrigida ainda. Selecione fotos acima ou abra a câmera em Corrigir."}
          </div>
        ) : (
          visibleSubmissions.map((sub) => (
            <div key={sub.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-xs font-bold text-slate-900">{sub.variationCode}</span>
                  {sub.status === "pending_review" ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                      Conferir
                    </span>
                  ) : null}
                </div>
                <span className="font-mono text-sm font-bold text-indigo-700">
                  {sub.finalScore.toFixed(2)} / {sub.maxScore.toFixed(2)}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Aluno Vinculado</label>
                <select
                  value={sub.studentId || ""}
                  onChange={(e) => void handleBindStudent(sub.id, e.target.value)}
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                >
                  <option value="">Sem vínculo (Avulsa)</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.enrollmentCode} — {st.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <div className="text-[11px] text-slate-500">Objetiva</div>
                  <div className="font-mono text-sm font-semibold">{sub.objectiveScore.toFixed(2)}</div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Discursiva</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    key={`m-${sub.id}-${sub.discursiveScore}`}
                    defaultValue={sub.discursiveScore.toFixed(2)}
                    onBlur={(e) => {
                      const parsed = Number(e.target.value.replace(",", "."));
                      if (!Number.isNaN(parsed)) void handleDiscursiveChange(sub.id, Math.max(0, parsed));
                    }}
                    className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono text-right"
                  />
                </div>
              </div>

              {sub.scanImageBase64 ? (
                <button
                  type="button"
                  onClick={() => setAuditImage(sub.scanImageBase64)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold"
                >
                  <Eye className="w-4 h-4" />
                  Ver Recorte da Folha
                </button>
              ) : null}
            </div>
          ))
        )}
      </div>

      {/* Tabela desktop (>= md) */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
            <tr>
              <th className="text-left px-4 py-3">Código Prova</th>
              <th className="text-left px-4 py-3">Aluno Vinculado</th>
              <th className="text-right px-4 py-3">Objetiva</th>
              <th className="text-right px-4 py-3">Discursiva</th>
              <th className="text-right px-4 py-3">Nota Final</th>
              <th className="text-center px-4 py-3">Conferir Folha</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleSubmissions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                  {reviewFilter === "pending_review"
                    ? "Nenhuma folha pendente de conferência."
                    : "Nenhuma folha corrigida ainda. Selecione fotos acima ou use a câmera em Corrigir."}
                </td>
              </tr>
            ) : (
              visibleSubmissions.map((sub) => (
                <tr key={sub.id}>
                  <td className="px-4 py-3 font-mono text-xs font-bold">
                    <div className="flex items-center gap-2">
                      <span>{sub.variationCode}</span>
                      {sub.status === "pending_review" ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          Conferir
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={sub.studentId || ""}
                      onChange={(e) => void handleBindStudent(sub.id, e.target.value)}
                      className="border border-slate-300 rounded px-2 py-1 text-xs bg-white max-w-[220px]"
                    >
                      <option value="">Sem vínculo (Avulsa)</option>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.enrollmentCode} — {st.fullName}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">
                    {sub.objectiveScore.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="text"
                      inputMode="decimal"
                      key={`${sub.id}-${sub.discursiveScore}`}
                      defaultValue={sub.discursiveScore.toFixed(2)}
                      onBlur={(e) => {
                        const parsed = Number(e.target.value.replace(",", "."));
                        if (!Number.isNaN(parsed)) void handleDiscursiveChange(sub.id, Math.max(0, parsed));
                      }}
                      className="w-20 border border-slate-300 rounded px-2 py-1 text-xs font-mono text-right"
                    />
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-bold text-indigo-700">
                    {sub.finalScore.toFixed(2)} / {sub.maxScore.toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {sub.scanImageBase64 ? (
                      <button
                        type="button"
                        onClick={() => setAuditImage(sub.scanImageBase64)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Ver Recorte
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {auditImage ? (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-4 max-w-2xl w-full space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Conferência das Marcações</h4>
              <button
                type="button"
                onClick={() => setAuditImage(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img src={auditImage} alt="Conferência das marcações" className="w-full h-auto rounded border border-slate-200" />
          </div>
        </div>
      ) : null}
    </TeacherShell>
  );
}
