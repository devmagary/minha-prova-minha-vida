"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  SlidersHorizontal,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import type { QuestionOverrideInput, ReleaseLevel } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { getSessionMeta, saveJobPack } from "@/lib/offlineDb";
import {
  fileOrBlobToBytes,
  gradeImageLocal,
  prefetchOfflineSessionAndJobs,
  warmupOmrWorker,
} from "@/lib/omrWasmClient";
import type { GradingSubmissionDTO, PrintJobDTO, PrintVariationDTO, StudentDTO } from "@/lib/types";

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

interface DetectedRowShape {
  order?: number;
  type?: string;
  status?: string;
  selectedIndices?: number[];
  tfMarks?: Array<"T" | "F" | "blank" | "multiple_marked">;
  fillRatios?: number[];
  needsReview?: boolean;
  earnedPoints?: number;
  maxPoints?: number;
  isCorrect?: boolean;
}

function summarizeReviewReasons(
  sub: GradingSubmissionDTO,
  variation?: PrintVariationDTO,
): string {
  const detected = (sub.detectedAnswers || []) as DetectedRowShape[];
  const blanks: number[] = [];
  const multiples: number[] = [];
  const lowConf: number[] = [];

  for (const d of detected) {
    if (typeof d.order !== "number") continue;
    if (d.type === "open") continue;
    if (d.status === "blank") blanks.push(d.order);
    else if (d.status === "multiple_marked") multiples.push(d.order);
    else if (d.status === "low_confidence" || d.needsReview) lowConf.push(d.order);
  }

  const parts: string[] = [];
  if (blanks.length > 0) {
    const shown = blanks.slice(0, 4).map((n) => `Q.${n}`).join(", ");
    parts.push(`${blanks.length} em branco (${shown}${blanks.length > 4 ? "…" : ""})`);
  }
  if (multiples.length > 0) {
    const shown = multiples.slice(0, 4).map((n) => `Q.${n}`).join(", ");
    parts.push(`${multiples.length} dupla marcação (${shown}${multiples.length > 4 ? "…" : ""})`);
  }
  if (lowConf.length > 0) {
    const shown = lowConf.slice(0, 4).map((n) => `Q.${n}`).join(", ");
    parts.push(`${lowConf.length} traço fraco (${shown}${lowConf.length > 4 ? "…" : ""})`);
  }

  const hasOpen = variation?.answerKey.some((ak) => ak.type === "open" && !ak.annulled);
  if (hasOpen && sub.discursiveScore <= 0 && parts.length === 0) {
    parts.push("Discursiva pendente");
  }

  if (parts.length === 0 && sub.status === "pending_review") {
    parts.push("Verificação manual recomendada");
  }
  return parts.join(" · ");
}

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
  const [reviewFilter, setReviewFilter] = useState<"all" | "pending_review" | "missing">("all");
  const [showCodes, setShowCodes] = useState(false);
  const [codesCopied, setCodesCopied] = useState(false);
  const [portalLinkCopied, setPortalLinkCopied] = useState(false);
  const [regradeOpen, setRegradeOpen] = useState(false);
  const [regradeOrder, setRegradeOrder] = useState<number>(1);
  const [regradeAction, setRegradeAction] = useState<"annul" | "change_key">("annul");
  const [regradeCorrectIdx, setRegradeCorrectIdx] = useState<number>(0);
  const [regradeTfKey, setRegradeTfKey] = useState<boolean[]>([true, false, true]);
  const [regrading, setRegrading] = useState(false);
  const [auditSubId, setAuditSubId] = useState<string | null>(null);
  const [draftOverrides, setDraftOverrides] = useState<Record<number, QuestionOverrideInput>>({});
  const [savingAudit, setSavingAudit] = useState(false);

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

  async function handleConfirmReview(submissionId: string) {
    await fetch(`/api/submissions/${submissionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "confirmed" }),
    });
    await loadDetails();
  }

  function openAuditModal(subId: string) {
    setDraftOverrides({});
    setAuditSubId(subId);
  }

  async function handleSaveAudit(confirmAfter: boolean) {
    if (!auditSubId) return;
    setSavingAudit(true);
    try {
      const overridesList = Object.values(draftOverrides);
      const res = await fetch(`/api/submissions/${auditSubId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(overridesList.length > 0 ? { questionOverrides: overridesList } : {}),
          ...(confirmAfter ? { status: "confirmed" } : {}),
        }),
      });
      if (res.ok) {
        setDraftOverrides({});
        await loadDetails();
        if (confirmAfter) {
          setAuditSubId(null);
          setMessage("Folha conferida e nota atualizada.");
        } else {
          setMessage("Alterações das bolhas salvas com sucesso.");
        }
      }
    } finally {
      setSavingAudit(false);
    }
  }

  if (!job) {
    return (
      <TeacherShell title="Correção da Prova">
        <div className="text-sm text-slate-500">Carregando correções...</div>
      </TeacherShell>
    );
  }

  const pendingReviewSubmissions = submissions.filter((s) => s.status === "pending_review");
  const submittedVarIds = new Set(submissions.map((s) => s.variationId));
  const missingVariations = variations.filter((v) => !submittedVarIds.has(v.id));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const visibleSubmissions =
    reviewFilter === "pending_review" ? pendingReviewSubmissions : submissions;
  const variationById = new Map(variations.map((v) => [v.id, v]));
  const auditSub = auditSubId ? (submissions.find((s) => s.id === auditSubId) ?? null) : null;
  const auditVariation = auditSub ? variationById.get(auditSub.variationId) : undefined;

  const baseVariation = variations.find((v) => v.variationIndex === 0) ?? variations[0];
  const selectedRegradeItem = baseVariation?.answerKey.find((ak) => ak.order === regradeOrder);
  const baseRegradeQOrder = (
    baseVariation?.questionOrder as Array<{ order?: number; optionOrder?: number[] }> | undefined
  )?.find((q) => q.order === regradeOrder);
  const regradeMcOptionsCount =
    baseRegradeQOrder?.optionOrder && baseRegradeQOrder.optionOrder.length > 0
      ? Math.min(8, baseRegradeQOrder.optionOrder.length)
      : Math.min(8, Math.max(5, (selectedRegradeItem?.correctIndex ?? 0) + 1));

  async function handleCopyCodesList() {
    const lines = variations.map((v) => {
      const st = v.studentId ? studentById.get(v.studentId) : undefined;
      return `${v.variationCode} | PIN: ${v.variationPin || "—"}${st ? ` | ${st.enrollmentCode} — ${st.fullName}` : ""}`;
    });
    await navigator.clipboard.writeText(lines.join("\n")).catch(() => undefined);
    setCodesCopied(true);
    setTimeout(() => setCodesCopied(false), 2500);
  }

  async function handleCopyPortalLink() {
    if (!job) return;
    const codeParam =
      variations.length === 1 && variations[0]
        ? variations[0].variationCode
        : `${job.publicJobCode}.`;
    const url = `${window.location.origin}/resultado?code=${encodeURIComponent(codeParam)}`;
    await navigator.clipboard.writeText(url).catch(() => undefined);
    setPortalLinkCopied(true);
    setTimeout(() => setPortalLinkCopied(false), 2500);
  }

  function openRegradeModal() {
    const first = baseVariation?.answerKey[0];
    if (first) {
      setRegradeOrder(first.order);
      setRegradeAction("annul");
      setRegradeCorrectIdx(first.correctIndex ?? 0);
      setRegradeTfKey(first.tfKey ? [...first.tfKey] : [true, false, true]);
    }
    setRegradeOpen(true);
  }

  function handleSelectRegradeQuestion(nextOrder: number) {
    setRegradeOrder(nextOrder);
    const found = baseVariation?.answerKey.find((ak) => ak.order === nextOrder);
    if (found) {
      setRegradeCorrectIdx(found.correctIndex ?? 0);
      setRegradeTfKey(found.tfKey ? [...found.tfKey] : [true, false, true]);
      if (found.type === "open") {
        setRegradeAction("annul");
      }
    }
  }

  async function handleApplyRegrade() {
    if (!job) return;
    setRegrading(true);
    try {
      const res = await fetch(`/api/jobs/${job.id}/regrade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionOrder: regradeOrder,
          action: regradeAction,
          ...(regradeAction === "change_key" && selectedRegradeItem?.type === "mc"
            ? { newCorrectIndex: regradeCorrectIdx }
            : {}),
          ...(regradeAction === "change_key" && selectedRegradeItem?.type === "tf"
            ? { newTfKey: regradeTfKey }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        updatedVariationsCount?: number;
        updatedSubmissionsCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setMessage(data.error || "Falha ao recalcular gabarito.");
        return;
      }
      setRegradeOpen(false);
      await loadDetails();
      setMessage(
        `Gabarito atualizado em ${data.updatedVariationsCount ?? variations.length} modelo(s) e ${data.updatedSubmissionsCount ?? submissions.length} folha(s) recalculada(s).`,
      );
    } finally {
      setRegrading(false);
    }
  }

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
          {baseVariation && baseVariation.answerKey.length > 0 ? (
            <button
              type="button"
              onClick={openRegradeModal}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold"
            >
              <SlidersHorizontal className="w-4 h-4" />
              Anular / Ajustar Gabarito
            </button>
          ) : null}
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveRelease()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Salvar Política de Liberação
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPortalLink()}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold"
            >
              <Copy className="w-3.5 h-3.5" />
              {portalLinkCopied ? "Link copiado!" : "Copiar Link do Portal"}
            </button>
          </div>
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
          <button
            type="button"
            onClick={() => setReviewFilter("missing")}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              reviewFilter === "missing"
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-indigo-700 border-indigo-300"
            }`}
          >
            Faltam Corrigir ({missingVariations.length})
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowCodes((prev) => !prev)}
            className="min-h-[44px] inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 hover:text-indigo-700"
          >
            {showCodes ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {showCodes
              ? `Ocultar códigos e PINs (${variations.length})`
              : `Mostrar códigos e PINs (${variations.length})`}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyCodesList()}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <Copy className="w-3.5 h-3.5" />
            {codesCopied ? "Copiado!" : "Copiar lista"}
          </button>
        </div>

        {showCodes ? (
          <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-slate-100">
            {variations.map((v) => {
              const st = v.studentId ? studentById.get(v.studentId) : undefined;
              return (
                <div
                  key={v.id}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs flex items-center gap-2"
                >
                  <span className="font-mono font-bold text-slate-800">{v.variationCode}</span>
                  <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                    {v.variationPin || "—"}
                  </span>
                  {st ? (
                    <span className="text-[11px] text-slate-600 truncate max-w-[160px]">
                      {st.fullName}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {reviewFilter === "missing" ? (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
          {missingVariations.length === 0 ? (
            <div className="p-4 text-center text-xs text-emerald-700 font-medium">
              Todas as folhas emitidas já foram corrigidas!
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {missingVariations.map((v) => {
                const st = v.studentId ? studentById.get(v.studentId) : undefined;
                return (
                  <div
                    key={v.id}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900">{v.variationCode}</div>
                      {st ? (
                        <div className="text-slate-700 truncate">
                          {st.enrollmentCode} — {st.fullName}
                        </div>
                      ) : (
                        <div className="text-slate-500">Cartão avulso ainda não enviado</div>
                      )}
                    </div>
                    <span className="font-mono text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-1 rounded shrink-0">
                      PIN: {v.variationPin || "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>

      {/* Cards empilhados para mobile (< md) */}
      <div className="md:hidden space-y-3">
        {visibleSubmissions.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
            {reviewFilter === "pending_review"
              ? "Nenhuma folha pendente de conferência."
              : "Nenhuma folha corrigida ainda. Selecione fotos acima ou abra a câmera em Corrigir."}
          </div>
        ) : (
          visibleSubmissions.map((sub) => {
            const subVar = variationById.get(sub.variationId);
            const reasonText =
              sub.status === "pending_review" ? summarizeReviewReasons(sub, subVar) : "";
            return (
              <div key={sub.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{sub.variationCode}</span>
                      {sub.status === "pending_review" ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                          Conferir
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          <Check className="w-3 h-3" />
                          Conferida
                        </span>
                      )}
                    </div>
                    {reasonText ? (
                      <p className="text-[11px] text-amber-800 mt-1">{reasonText}</p>
                    ) : null}
                  </div>
                  <span className="font-mono text-sm font-bold text-indigo-700 shrink-0">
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

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openAuditModal(sub.id)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold"
                  >
                    <Eye className="w-4 h-4" />
                    {sub.scanImageBase64 ? "Ver Recorte" : "Conferir Respostas"}
                  </button>
                  {sub.status === "pending_review" ? (
                    <button
                      type="button"
                      onClick={() => void handleConfirmReview(sub.id)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Confirmar
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })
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
              visibleSubmissions.map((sub) => {
                const subVar = variationById.get(sub.variationId);
                const reasonText =
                  sub.status === "pending_review" ? summarizeReviewReasons(sub, subVar) : "";
                return (
                  <tr key={sub.id}>
                    <td className="px-4 py-3 font-mono text-xs font-bold">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{sub.variationCode}</span>
                        {sub.status === "pending_review" ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                            Conferir
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            <Check className="w-3 h-3" />
                            Conferida
                          </span>
                        )}
                      </div>
                      {reasonText ? (
                        <div className="font-sans font-normal text-[11px] text-amber-800 mt-1">
                          {reasonText}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={sub.studentId || ""}
                        onChange={(e) => void handleBindStudent(sub.id, e.target.value)}
                        className="min-h-[44px] border border-slate-300 rounded px-2 py-1 text-xs bg-white max-w-[220px]"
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
                        className="w-20 min-h-[44px] border border-slate-300 rounded px-2 py-1 text-xs font-mono text-right"
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-indigo-700">
                      {sub.finalScore.toFixed(2)} / {sub.maxScore.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="inline-flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openAuditModal(sub.id)}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {sub.scanImageBase64 ? "Ver Recorte" : "Conferir"}
                        </button>
                        {sub.status === "pending_review" ? (
                          <button
                            type="button"
                            onClick={() => void handleConfirmReview(sub.id)}
                            title="Confirmar conferência"
                            className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirmar
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </>
      )}

      {auditSub ? (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    Conferência das Marcações — {auditSub.variationCode}
                  </h4>
                  {auditSub.status === "pending_review" ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                      Conferir
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      Conferida
                    </span>
                  )}
                </div>
                {auditSub.studentName ? (
                  <p className="text-xs text-slate-500">{auditSub.studentName}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setAuditSubId(null);
                  setDraftOverrides({});
                }}
                aria-label="Fechar janela de conferência"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 grid lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                {auditSub.scanImageBase64 ? (
                  <img
                    src={auditSub.scanImageBase64}
                    alt="Conferência das marcações"
                    className="w-full h-auto rounded-lg border border-slate-200"
                  />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                    Imagem do cartão não armazenada para esta leitura.
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div>
                    <div className="text-[11px] text-slate-500">Objetiva</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {auditSub.objectiveScore.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Discursiva</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {auditSub.discursiveScore.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Nota Final</div>
                    <div className="font-mono text-sm font-bold text-indigo-700">
                      {auditSub.finalScore.toFixed(2)} / {auditSub.maxScore.toFixed(2)}
                    </div>
                  </div>
                </div>

                {auditSub.status === "pending_review" ? (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <strong>Motivo do alerta:</strong>{" "}
                    {summarizeReviewReasons(auditSub, auditVariation)}
                  </div>
                ) : null}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 mb-1">
                  Ajuste Manual de Bolhas (clique para corrigir rasura ou traço fraco)
                </div>
                {(auditVariation?.answerKey ?? []).map((ak) => {
                  const detectedList = (auditSub.detectedAnswers || []) as DetectedRowShape[];
                  const det = detectedList.find((d) => d.order === ak.order);
                  const draft = draftOverrides[ak.order];
                  const isFlagged = Boolean(det?.needsReview && !draft);

                  if (ak.type === "open") {
                    return (
                      <div
                        key={ak.order}
                        className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs flex items-center justify-between"
                      >
                        <span className="font-mono font-bold text-slate-800">Q.{ak.order}</span>
                        <span className="text-slate-600">
                          Questão discursiva — ajuste a nota no campo Discursiva da tabela.
                        </span>
                      </div>
                    );
                  }

                  if (ak.type === "mc") {
                    const currentSel = draft?.selectedIndices ?? det?.selectedIndices ?? [];
                    const optionCount = Math.min(
                      8,
                      Math.max(5, det?.fillRatios?.length ?? 0, (ak.correctIndex ?? 0) + 1),
                    );
                    const officialLetter = ak.annulled
                      ? "Anulada"
                      : ak.correctIndex !== null && ak.correctIndex !== undefined
                        ? (LETTERS[ak.correctIndex] ?? String(ak.correctIndex + 1))
                        : "—";

                    return (
                      <div
                        key={ak.order}
                        className={`p-2.5 rounded-lg border text-xs space-y-2 ${
                          isFlagged
                            ? "border-amber-300 bg-amber-50/70"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-900">Q.{ak.order}</span>
                            <span className="text-[11px] text-slate-500">Gab: {officialLetter}</span>
                          </div>
                          {draft ? (
                            <span className="text-[11px] font-semibold text-indigo-700">Editada</span>
                          ) : det?.status === "blank" ? (
                            <span className="text-[11px] font-semibold text-amber-800">Em branco</span>
                          ) : det?.status === "multiple_marked" ? (
                            <span className="text-[11px] font-semibold text-amber-800">Dupla marcação</span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {Array.from({ length: optionCount }, (_, optIdx) => {
                            const selected = currentSel.length === 1 && currentSel[0] === optIdx;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() =>
                                  setDraftOverrides((prev) => ({
                                    ...prev,
                                    [ak.order]: { order: ak.order, selectedIndices: [optIdx] },
                                  }))
                                }
                                className={`min-w-[44px] min-h-[44px] rounded-lg font-bold border transition-colors ${
                                  selected
                                    ? "bg-indigo-600 text-white border-indigo-600"
                                    : currentSel.includes(optIdx)
                                      ? "bg-amber-100 text-amber-900 border-amber-400"
                                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                                }`}
                              >
                                {LETTERS[optIdx]}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() =>
                              setDraftOverrides((prev) => ({
                                ...prev,
                                [ak.order]: { order: ak.order, selectedIndices: [] },
                              }))
                            }
                            className={`min-h-[44px] px-2.5 rounded-lg font-semibold border ${
                              currentSel.length === 0
                                ? "bg-slate-800 text-white border-slate-800"
                                : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            Em branco
                          </button>
                        </div>
                      </div>
                    );
                  }

                  const tfExpected = ak.tfKey ?? [];
                  const currentTf =
                    draft?.tfMarks ??
                    tfExpected.map((_, idx) => {
                      const raw = det?.tfMarks?.[idx];
                      return raw === "T" || raw === "F" ? raw : ("blank" as const);
                    });

                  return (
                    <div
                      key={ak.order}
                      className={`p-2.5 rounded-lg border text-xs space-y-2 ${
                        isFlagged ? "border-amber-300 bg-amber-50/70" : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900">Q.{ak.order} (V/F)</span>
                        <span className="text-[11px] text-slate-500">
                          Gab: {ak.annulled ? "Anulada" : tfExpected.map((b) => (b ? "V" : "F")).join("·")}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {tfExpected.map((_, subIdx) => {
                          const val = currentTf[subIdx] ?? "blank";
                          const nextVal: "T" | "F" | "blank" =
                            val === "T" ? "F" : val === "F" ? "blank" : "T";
                          return (
                            <button
                              key={subIdx}
                              type="button"
                              onClick={() => {
                                const updatedTf = [...currentTf];
                                updatedTf[subIdx] = nextVal;
                                setDraftOverrides((prev) => ({
                                  ...prev,
                                  [ak.order]: { order: ak.order, tfMarks: updatedTf },
                                }));
                              }}
                              className={`min-w-[44px] min-h-[44px] px-2.5 rounded-lg font-bold border ${
                                val === "T"
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : val === "F"
                                    ? "bg-amber-600 text-white border-amber-600"
                                    : "bg-slate-100 text-slate-700 border-slate-300"
                              }`}
                            >
                              {String.fromCharCode(97 + subIdx)}:{val === "T" ? "V" : val === "F" ? "F" : "—"}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2 shrink-0">
              {Object.keys(draftOverrides).length > 0 ? (
                <button
                  type="button"
                  disabled={savingAudit}
                  onClick={() => void handleSaveAudit(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-indigo-600 text-indigo-700 hover:bg-indigo-50 text-xs font-semibold disabled:opacity-50"
                >
                  {savingAudit ? "Salvando..." : "Salvar Alterações"}
                </button>
              ) : null}
              <button
                type="button"
                disabled={savingAudit}
                onClick={() => void handleSaveAudit(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {savingAudit ? "Confirmando..." : "Confirmar Conferência"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {regradeOpen && baseVariation ? (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                Anular Questão ou Ajustar Gabarito Oficial
              </h4>
              <button
                type="button"
                onClick={() => setRegradeOpen(false)}
                aria-label="Fechar janela de ajuste de gabarito"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Questão do Modelo Base ({baseVariation.variationCode})
                </label>
                <select
                  value={regradeOrder}
                  onChange={(e) => handleSelectRegradeQuestion(Number(e.target.value))}
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
                >
                  {baseVariation.answerKey.map((ak) => {
                    const statusLabel = ak.annulled
                      ? "Anulada"
                      : ak.type === "mc"
                        ? `Gab: ${LETTERS[ak.correctIndex ?? 0] ?? "—"}`
                        : ak.type === "tf"
                          ? `Gab: ${(ak.tfKey ?? []).map((b) => (b ? "V" : "F")).join("·")}`
                          : "Discursiva";
                    return (
                      <option key={ak.order} value={ak.order}>
                        Q.{ak.order} — {statusLabel} ({Number(ak.points).toFixed(2)} pts)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="space-y-2">
                <label className="block font-semibold text-slate-700">Ação</label>
                <div className="grid gap-2">
                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      name="regrade-action"
                      checked={regradeAction === "annul"}
                      onChange={() => setRegradeAction("annul")}
                    />
                    <span>Anular questão (pontuação total para todos)</span>
                  </label>
                  {selectedRegradeItem && selectedRegradeItem.type !== "open" ? (
                    <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 cursor-pointer">
                      <input
                        type="radio"
                        name="regrade-action"
                        checked={regradeAction === "change_key"}
                        onChange={() => setRegradeAction("change_key")}
                      />
                      <span>Alterar gabarito oficial</span>
                    </label>
                  ) : null}
                </div>
              </div>

              {regradeAction === "change_key" && selectedRegradeItem?.type === "mc" ? (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Nova Alternativa Oficial (no modelo {baseVariation.variationCode})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.from({ length: regradeMcOptionsCount }, (_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setRegradeCorrectIdx(idx)}
                        className={`min-w-[44px] min-h-[44px] rounded-lg font-bold border ${
                          regradeCorrectIdx === idx
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        {LETTERS[idx]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {regradeAction === "change_key" && selectedRegradeItem?.type === "tf" ? (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Novo Gabarito V/F (no modelo {baseVariation.variationCode})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {regradeTfKey.map((val, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setRegradeTfKey((prev) => prev.map((b, i) => (i === idx ? !b : b)))
                        }
                        className={`min-w-[44px] min-h-[44px] px-3 rounded-lg font-bold border ${
                          val
                            ? "bg-emerald-600 text-white border-emerald-600"
                            : "bg-amber-600 text-white border-amber-600"
                        }`}
                      >
                        {String.fromCharCode(97 + idx)}:{val ? "V" : "F"}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                Esta alteração será mapeada automaticamente em{" "}
                <strong>{variations.length} modelo(s)</strong> (mesmo embaralhados) e recalculará{" "}
                <strong>{submissions.length} folha(s) já corrigida(s)</strong> sem precisar refotografar.
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRegradeOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={regrading}
                onClick={() => void handleApplyRegrade()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {regrading ? "Recalculando..." : "Aplicar e Recalcular Notas"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </TeacherShell>
  );
}
