"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  ImagePlus,
  Lock,
  Plus,
  Save,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  ANSWER_SHEET_POSITIONS,
  createLayoutFromPreset,
  distributeExamScores,
  EXAM_LANGUAGES,
  FONT_FAMILY_IDS,
  LAYOUT_PRESETS,
  PAPER_SIZE_IDS,
  type ExamGradingMode,
  type ExamLayoutConfig,
  type FontFamilyId,
  type LayoutPresetId,
  type PaperSizeId,
  type RandomizationMode,
  type TFScoringMode,
} from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { MathPreview } from "@/components/MathPreview";
import { NumericInput } from "@/components/NumericInput";
import { compressImageUnderLimit } from "@/lib/imageCompression";
import type { ClassDTO, ExamDTO, ExamGroupDTO, ExamQuestionItemDTO, QuestionDTO } from "@/lib/types";

const FONT_LABELS: Record<FontFamilyId, string> = {
  latin_modern: "Latin Modern (Acadêmica)",
  inter: "Inter (Sans Limpa)",
  times: "Times / Liberation Serif",
  arial: "Arial / Liberation Sans",
  atkinson: "Atkinson Hyperlegible (Acessível)",
};

const PAPER_LABELS: Record<PaperSizeId, string> = {
  a4: "A4 (21 × 29,7 cm)",
  letter: "Carta / US Letter",
  legal: "Ofício / Legal",
  a5: "A5 (14,8 × 21 cm)",
};

const STEPS = [
  { id: 1, label: "1. Questões" },
  { id: 2, label: "2. Notas & Cadeado" },
  { id: 3, label: "3. Cabeçalho & Diagramação" },
  { id: 4, label: "4. Visualizar e Baixar PDF" },
] as const;

export default function ExamBuilderPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [exam, setExam] = useState<ExamDTO | null>(null);
  const [bank, setBank] = useState<QuestionDTO[]>([]);
  const [classes, setClasses] = useState<Array<ClassDTO & { studentCount: number }>>([]);
  const [bankFilter, setBankFilter] = useState("");
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(1);

  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [statusMsg, setStatusMsg] = useState("");
  const [headerSizeKb, setHeaderSizeKb] = useState<number | null>(null);

  const [classId, setClassId] = useState("");
  const [variationCount, setVariationCount] = useState(4);
  const [randomizationMode, setRandomizationMode] =
    useState<RandomizationMode>("questions_and_items");
  const [previewPages, setPreviewPages] = useState<string[]>([]);
  const [previewPageIdx, setPreviewPageIdx] = useState(0);
  const [totalPagesCount, setTotalPagesCount] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [genStatus, setGenStatus] = useState("");
  const [genError, setGenError] = useState("");
  const [group, setGroup] = useState<ExamGroupDTO | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);

  const loadedRef = useRef(false);
  const examRef = useRef<ExamDTO | null>(null);
  examRef.current = exam;

  useEffect(() => {
    void fetch("/api/engine/warmup").catch(() => {});
  }, []);

  useEffect(() => {
    void Promise.all([
      fetch(`/api/exams/${params.id}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/questions?scope=all").then((r) => (r.ok ? r.json() : { questions: [] })),
      fetch("/api/classes").then((r) => (r.ok ? r.json() : { classes: [] })),
      fetch(`/api/exams/${params.id}/group`).then((r) => (r.ok ? r.json() : { group: null })),
    ]).then(([examData, bankData, classData, groupData]) => {
      if (examData?.exam) {
        setExam(examData.exam as ExamDTO);
        loadedRef.current = true;
      }
      setBank((bankData?.questions || []) as QuestionDTO[]);
      setClasses((classData?.classes || []) as Array<ClassDTO & { studentCount: number }>);
      setGroup((groupData?.group || null) as ExamGroupDTO | null);
    });
  }, [params.id]);

  async function handleCreateGroup() {
    if (!exam) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/exams/${exam.id}/group`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { group: ExamGroupDTO };
        setGroup(data.group);
      }
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleToggleGroupVisibility(nextVisible: boolean) {
    if (!exam) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/exams/${exam.id}/group`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareQuestionsVisible: nextVisible }),
      });
      if (res.ok) {
        const data = (await res.json()) as { group: ExamGroupDTO };
        setGroup(data.group);
      }
    } finally {
      setGroupBusy(false);
    }
  }

  // Autosave com debounce de 1.1s sempre que a avaliacao muda
  useEffect(() => {
    if (!loadedRef.current || !exam) return;
    setSaveState("saving");
    const timer = setTimeout(() => {
      void persistExam(exam, true);
    }, 1100);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    exam?.title,
    exam?.gradingMode,
    exam?.targetTotalScore,
    exam?.tfScoringMode,
    exam?.headerConfig,
    exam?.layoutConfig,
    exam?.items,
  ]);

  const scoreDist = useMemo(() => {
    if (!exam) return null;
    return distributeExamScores({
      targetTotal: exam.targetTotalScore,
      mode: exam.gradingMode,
      items: exam.items.map((it) => ({
        id: it.questionId,
        points: Number(it.points),
        locked: it.pointsLocked,
      })),
    });
  }, [exam]);

  function applyScoreDistribution(
    nextItems: ExamQuestionItemDTO[],
    targetTotal: number,
    mode: ExamGradingMode,
  ): ExamQuestionItemDTO[] {
    const dist = distributeExamScores({
      targetTotal,
      mode,
      items: nextItems.map((it) => ({
        id: it.questionId,
        points: Number(it.points),
        locked: it.pointsLocked,
      })),
    });
    const byId = new Map(dist.items.map((d) => [d.id, d.points]));
    return nextItems.map((it, idx) => ({
      ...it,
      position: idx + 1,
      points: byId.get(it.questionId) ?? it.points,
    }));
  }

  function addQuestionToExam(q: QuestionDTO) {
    if (!exam || exam.items.some((it) => it.questionId === q.id)) return;
    const raw: ExamQuestionItemDTO[] = [
      ...exam.items,
      {
        id: crypto.randomUUID(),
        examId: exam.id,
        questionId: q.id,
        position: exam.items.length + 1,
        points: 1,
        pointsLocked: false,
        discursiveLines: q.discursiveLines,
        drawingBoxLines: q.drawingBoxLines,
        question: q,
      },
    ];
    setExam({
      ...exam,
      items: applyScoreDistribution(raw, exam.targetTotalScore, exam.gradingMode),
    });
  }

  function removeQuestionFromExam(questionId: string) {
    if (!exam) return;
    const raw = exam.items.filter((it) => it.questionId !== questionId);
    setExam({
      ...exam,
      items: applyScoreDistribution(raw, exam.targetTotalScore, exam.gradingMode),
    });
  }

  function updateItemScore(questionId: string, nextPoints: number) {
    if (!exam) return;
    const raw = exam.items.map((it) =>
      it.questionId === questionId ? { ...it, points: Math.max(0, nextPoints), pointsLocked: true } : it,
    );
    setExam({
      ...exam,
      items: applyScoreDistribution(raw, exam.targetTotalScore, exam.gradingMode),
    });
  }

  function toggleItemLock(questionId: string) {
    if (!exam) return;
    const raw = exam.items.map((it) =>
      it.questionId === questionId ? { ...it, pointsLocked: !it.pointsLocked } : it,
    );
    setExam({
      ...exam,
      items: applyScoreDistribution(raw, exam.targetTotalScore, exam.gradingMode),
    });
  }

  function applyPreset(presetId: LayoutPresetId) {
    if (!exam) return;
    const updated = createLayoutFromPreset(presetId, {
      paperSize: exam.layoutConfig.paperSize,
      duplex: exam.layoutConfig.duplex,
      answerSheetPosition: exam.layoutConfig.answerSheetPosition,
      examLanguage: exam.layoutConfig.examLanguage,
    });
    setExam({ ...exam, layoutConfig: updated });
  }

  function updateLayout(patch: Partial<ExamLayoutConfig>) {
    if (!exam) return;
    setExam({ ...exam, layoutConfig: { ...exam.layoutConfig, ...patch } });
  }

  async function handleHeaderImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !exam) return;
    setGenError("");
    try {
      const compressed = await compressImageUnderLimit(file);
      setHeaderSizeKb(compressed.sizeKb);
      setExam({
        ...exam,
        headerConfig: { ...exam.headerConfig, customHeaderBase64: compressed.dataUri },
      });
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Erro ao comprimir imagem de cabeçalho.");
    }
  }

  async function persistExam(target: ExamDTO, silent = false): Promise<boolean> {
    setSaveState("saving");
    try {
      const res = await fetch(`/api/exams/${target.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: target.title,
          gradingMode: target.gradingMode,
          targetTotalScore: target.targetTotalScore,
          tfScoringMode: target.tfScoringMode,
          headerConfig: target.headerConfig,
          layoutConfig: target.layoutConfig,
          items: target.items,
        }),
      });
      if (res.ok) {
        setSaveState("saved");
        if (!silent) setStatusMsg("Avaliação salva.");
        return true;
      }
      setSaveState("error");
      return false;
    } catch {
      setSaveState("error");
      return false;
    }
  }

  async function handleGenerate(action: "preview" | "compile") {
    const current = examRef.current;
    if (!current) return;
    setGenerating(true);
    setGenError("");
    setGenStatus("Preparando visualização da prova...");
    try {
      await persistExam(current, true);
      const res = await fetch(`/api/exams/${current.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          classId: classId || null,
          variationCount,
          randomizationMode,
        }),
      });
      const data = (await res.json()) as {
        base64Png?: string;
        pages?: string[];
        pdfBase64?: string;
        pageCount?: number;
        renderedPages?: number;
        compileMs?: number;
        job?: { id: string; publicJobCode: string };
        error?: string;
      };
      if (!res.ok) {
        setGenStatus("");
        setGenError(data.error || "Não foi possível gerar a prova agora. Tente novamente.");
        return;
      }
      if (action === "preview") {
        const nextPages =
          Array.isArray(data.pages) && data.pages.length > 0
            ? data.pages
            : data.base64Png
              ? [data.base64Png]
              : [];
        setPreviewPages(nextPages);
        setPreviewPageIdx(0);
        setTotalPagesCount(data.pageCount ?? nextPages.length);
        setGenStatus(
          `Pré-visualização atualizada (${data.pageCount ?? nextPages.length} página(s)).`,
        );
      } else if (action === "compile" && data.pdfBase64) {
        const bytes = Uint8Array.from(atob(data.pdfBase64), (c) => c.charCodeAt(0));
        const blob = new Blob([bytes], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${data.job?.publicJobCode || "prova"}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        setGenStatus("");
        setStatusMsg(
          `PDF gerado com sucesso (${data.pageCount} página(s)) — Código da Prova: ${data.job?.publicJobCode}.`,
        );
      }
    } finally {
      setGenerating(false);
    }
  }

  if (!exam) {
    return (
      <TeacherShell title="Montador de Prova">
        <div className="text-sm text-slate-500">Carregando avaliação...</div>
      </TeacherShell>
    );
  }

  const selectedIds = new Set(exam.items.map((it) => it.questionId));
  const filteredBank = bank.filter((q) => {
    if (!bankFilter.trim()) return true;
    const term = bankFilter.toLowerCase();
    return `${q.shortCode} ${q.stemText} ${q.subjects.join(" ")}`.toLowerCase().includes(term);
  });

  return (
    <TeacherShell
      title={exam.title}
      subtitle="Fluxo guiado em 4 etapas: escolha questões, ajuste notas com cadeado, personalize cabeçalho/layout e baixe o PDF."
      actions={
        <>
          <span className="text-xs font-medium text-slate-500 px-2">
            {saveState === "saving"
              ? "Salvando..."
              : saveState === "saved"
                ? "Salvo"
                : saveState === "error"
                  ? "Erro ao salvar"
                  : ""}
          </span>
          <button
            type="button"
            onClick={() => router.push("/avaliacoes")}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-100"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </button>
          <button
            type="button"
            onClick={() => void persistExam(exam)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Save className="w-4 h-4" />
            Salvar
          </button>
        </>
      }
    >
      {/* Barra Stepper Guiada */}
      <div className="bg-white rounded-xl border border-slate-200 p-2.5 mb-5 grid grid-cols-2 lg:grid-cols-4 gap-2">
        {STEPS.map((st) => {
          const active = activeStep === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                setActiveStep(st.id);
                if (st.id === 4 && exam.items.length > 0 && previewPages.length === 0) {
                  void handleGenerate("preview");
                }
              }}
              className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors ${
                active
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {st.id < activeStep ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : null}
              {st.label}
            </button>
          );
        })}
      </div>

      {statusMsg ? (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex justify-between">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg("")} className="underline">
            Fechar
          </button>
        </div>
      ) : null}

      {/* Painel Prova em Grupo */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs">
          <span className="font-bold text-slate-800">Prova em Grupo: </span>
          {group ? (
            <span className="text-slate-600">
              Código{" "}
              <code className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">
                {group.inviteCode}
              </code>{" "}
              · {group.members.length} professor(es)
            </span>
          ) : (
            <span className="text-slate-500">
              Privada (gere um código para colaborar mantendo suas questões ocultas por padrão).
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!group ? (
            <button
              type="button"
              disabled={groupBusy}
              onClick={() => void handleCreateGroup()}
              className="min-h-[44px] px-3.5 py-2 rounded-lg border border-indigo-300 text-indigo-700 hover:bg-indigo-50 text-xs font-semibold"
            >
              Criar Código de Grupo
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(group.inviteCode);
                  setStatusMsg(`Código ${group.inviteCode} copiado.`);
                }}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50"
              >
                Copiar Código
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={groupBusy}
                  checked={group.shareQuestionsVisible}
                  onChange={(e) => void handleToggleGroupVisibility(e.target.checked)}
                />
                Permitir que colegas vejam os enunciados das questões
              </label>
            </>
          )}
        </div>
      </div>

      {/* Etapa 1: Questoes */}
      {activeStep === 1 ? (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">Banco de Questões</h3>
              <span className="text-xs text-slate-500">{filteredBank.length} itens</span>
            </div>
            <input
              type="text"
              value={bankFilter}
              onChange={(e) => setBankFilter(e.target.value)}
              placeholder="Buscar por código, enunciado ou disciplina..."
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {filteredBank.map((q) => {
                const added = selectedIds.has(q.id);
                return (
                  <div
                    key={q.id}
                    className="p-3 rounded-lg border border-slate-200 flex items-start justify-between gap-2 bg-slate-50/60"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200">
                          {q.shortCode}
                        </span>
                        <span className="text-[11px] uppercase font-semibold text-indigo-700">
                          {q.type}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 line-clamp-2">
                        <MathPreview text={q.stemText} />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={added}
                      onClick={() => addQuestionToExam(q)}
                      className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-indigo-600 text-white disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-800">
                  Questões na Prova ({exam.items.length})
                </h3>
              </div>
              {exam.items.length === 0 ? (
                <p className="text-xs text-slate-500 py-10 text-center">
                  Adicione questões do painel à esquerda para montar a avaliação.
                </p>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {exam.items.map((it, idx) => (
                    <div
                      key={it.questionId}
                      className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-slate-800 mr-2">Q.{idx + 1}</span>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 mr-2">
                          {it.question?.shortCode || it.questionId.slice(0, 6)}
                        </span>
                        {it.question?.stemText.includes("visualização oculta por padrão") ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                            <Lock className="w-3 h-3" />
                            Questão privada de colega (oculta por padrão)
                          </span>
                        ) : null}
                        <div className="text-xs text-slate-700 line-clamp-1 mt-1">
                          <MathPreview text={it.question?.stemText || ""} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeQuestionFromExam(it.questionId)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 shrink-0"
                        title="Remover da prova"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveStep(2)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                Avançar para Notas & Cadeado
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Etapa 2: Notas & Cadeado */}
      {activeStep === 2 ? (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Título da Prova</label>
              <input
                type="text"
                value={exam.title}
                onChange={(e) => setExam({ ...exam, title: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Modo de Nota</label>
              <select
                value={exam.gradingMode}
                onChange={(e) => {
                  const mode = e.target.value as ExamGradingMode;
                  setExam({
                    ...exam,
                    gradingMode: mode,
                    items: applyScoreDistribution(exam.items, exam.targetTotalScore, mode),
                  });
                }}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="target_auto">Nota Alvo (Redistribuição Auto)</option>
                <option value="free_sum">Soma Livre por Questão</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nota Alvo</label>
              <NumericInput
                value={exam.targetTotalScore}
                min={0}
                max={1000}
                step={0.5}
                ariaLabel="Nota Alvo"
                onChange={(nextTarget) => {
                  setExam({
                    ...exam,
                    targetTotalScore: nextTarget,
                    items: applyScoreDistribution(exam.items, nextTarget, exam.gradingMode),
                  });
                }}
                className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Pontuação V/F</label>
              <select
                value={exam.tfScoringMode}
                onChange={(e) => setExam({ ...exam, tfScoringMode: e.target.value as TFScoringMode })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="proportional">Proporcional por item</option>
                <option value="all_or_nothing">Tudo-ou-Nada</option>
              </select>
            </div>
          </div>

          {scoreDist?.status === "overflow" ? (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
              Atenção: as questões travadas somam {scoreDist.currentTotal.toFixed(2)} pts e excedem a
              Nota Alvo ({scoreDist.targetTotal.toFixed(2)} pts) em {scoreDist.overflowBy.toFixed(2)} pts.
            </div>
          ) : null}

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-bold text-slate-800">Distribuição de Pontos</h3>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                Soma atual: {(scoreDist?.currentTotal ?? 0).toFixed(2)} pts
              </span>
            </div>
            {exam.items.map((it, idx) => (
              <div
                key={it.questionId}
                className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-bold text-slate-800 mr-2">Q.{idx + 1}</span>
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 mr-2">
                    {it.question?.shortCode || it.questionId.slice(0, 6)}
                  </span>
                  <div className="text-xs text-slate-700 line-clamp-1 mt-1">
                    <MathPreview text={it.question?.stemText || ""} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <NumericInput
                    value={it.points}
                    min={0}
                    max={1000}
                    step={0.25}
                    ariaLabel={`Pontos da questão ${idx + 1}`}
                    onChange={(val) => updateItemScore(it.questionId, val)}
                    className="w-20 min-h-[44px] border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono text-right bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => toggleItemLock(it.questionId)}
                    className={`p-1.5 rounded-lg border ${
                      it.pointsLocked
                        ? "bg-amber-50 border-amber-300 text-amber-700"
                        : "bg-slate-50 border-slate-200 text-slate-500"
                    }`}
                  >
                    {it.pointsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            ))}
            <div className="flex justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveStep(1)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                ← Voltar
              </button>
              <button
                type="button"
                onClick={() => setActiveStep(3)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                Avançar para Cabeçalho & Layout
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Etapa 3: Cabecalho & Layout */}
      {activeStep === 3 ? (
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-800">Cabeçalho da Prova (Texto ou Imagem)</h3>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">Cabeçalho em Formato de Imagem</span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {exam.headerConfig.customHeaderBase64 ? "Substituir Imagem" : "Enviar Imagem do Cabeçalho"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => void handleHeaderImageUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>
              {exam.headerConfig.customHeaderBase64 ? (
                <div className="space-y-2">
                  <img
                    src={exam.headerConfig.customHeaderBase64}
                    alt="Cabeçalho personalizado"
                    className="w-full max-h-32 object-contain rounded border border-slate-300 bg-white p-1"
                  />
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      {headerSizeKb ? "Imagem pronta para impressão" : "Imagem carregada"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderSizeKb(null);
                        setExam({
                          ...exam,
                          headerConfig: { ...exam.headerConfig, customHeaderBase64: null },
                        });
                      }}
                      className="inline-flex items-center gap-1 text-red-600 font-semibold hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remover Imagem e Usar Texto
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Opcional: quando enviada, a imagem substitui o cabeçalho textual automático no PDF.
                </p>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Instituição"
                value={exam.headerConfig.institution}
                onChange={(e) =>
                  setExam({
                    ...exam,
                    headerConfig: { ...exam.headerConfig, institution: e.target.value },
                  })
                }
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Disciplina"
                value={exam.headerConfig.discipline}
                onChange={(e) =>
                  setExam({
                    ...exam,
                    headerConfig: { ...exam.headerConfig, discipline: e.target.value },
                  })
                }
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Professor(a)"
                value={exam.headerConfig.professor}
                onChange={(e) =>
                  setExam({
                    ...exam,
                    headerConfig: { ...exam.headerConfig, professor: e.target.value },
                  })
                }
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Instruções gerais"
                value={exam.headerConfig.instructions}
                onChange={(e) =>
                  setExam({
                    ...exam,
                    headerConfig: { ...exam.headerConfig, instructions: e.target.value },
                  })
                }
                className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-800">5 Modos de Diagramação & Overrides</h3>
            <div className="grid sm:grid-cols-2 gap-2">
              {Object.values(LAYOUT_PRESETS).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`text-left p-2.5 rounded-lg border text-xs transition-colors ${
                    exam.layoutConfig.preset === p.id
                      ? "border-indigo-600 bg-indigo-50 text-indigo-950"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="font-bold">{p.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{p.description}</div>
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Fonte</label>
                <select
                  value={exam.layoutConfig.fontFamily}
                  onChange={(e) => updateLayout({ fontFamily: e.target.value as FontFamilyId })}
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white"
                >
                  {FONT_FAMILY_IDS.map((f) => (
                    <option key={f} value={f}>
                      {FONT_LABELS[f]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Tamanho da Fonte: {exam.layoutConfig.fontSizePt}pt
                </label>
                <input
                  type="range"
                  min={8}
                  max={18}
                  step={0.5}
                  value={exam.layoutConfig.fontSizePt}
                  onChange={(e) => updateLayout({ fontSizePt: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Papel</label>
                <select
                  value={exam.layoutConfig.paperSize}
                  onChange={(e) => updateLayout({ paperSize: e.target.value as PaperSizeId })}
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white"
                >
                  {PAPER_SIZE_IDS.map((ps) => (
                    <option key={ps} value={ps}>
                      {PAPER_LABELS[ps]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Colunas</label>
                  <select
                    value={exam.layoutConfig.columns}
                    onChange={(e) => updateLayout({ columns: Number(e.target.value) as 1 | 2 })}
                    className="w-full border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white"
                  >
                    <option value={1}>1 Coluna</option>
                    <option value={2}>2 Colunas</option>
                  </select>
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Idioma</label>
                  <select
                    value={exam.layoutConfig.examLanguage}
                    onChange={(e) =>
                      updateLayout({ examLanguage: e.target.value as (typeof EXAM_LANGUAGES)[number] })
                    }
                    className="w-full border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white"
                  >
                    <option value="pt-BR">PT-BR</option>
                    <option value="en">EN</option>
                    <option value="es">ES</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
              {(
                [
                  { side: "top", label: "Superior" },
                  { side: "right", label: "Direita" },
                  { side: "bottom", label: "Inferior" },
                  { side: "left", label: "Esquerda" },
                ] as const
              ).map(({ side, label }) => (
                <div key={side}>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Margem {label}
                  </label>
                  <NumericInput
                    value={exam.layoutConfig.marginsCm[side]}
                    min={0.4}
                    max={4}
                    step={0.1}
                    ariaLabel={`Margem ${label}`}
                    onChange={(val) =>
                      updateLayout({
                        marginsCm: {
                          ...exam.layoutConfig.marginsCm,
                          [side]: val,
                        },
                      })
                    }
                    className="w-full min-h-[44px] border border-slate-300 rounded px-2 py-1 text-xs font-mono bg-white"
                  />
                </div>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Posição do Cartão-Resposta
                </label>
                <select
                  value={exam.layoutConfig.answerSheetPosition}
                  onChange={(e) =>
                    updateLayout({
                      answerSheetPosition: e.target.value as (typeof ANSWER_SHEET_POSITIONS)[number],
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white"
                >
                  <option value="first_page">Topo da 1ª Página</option>
                  <option value="last_page">Final da Prova</option>
                  <option value="separate_sheet">Folha Separada (Destacável)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pb-2">
                <input
                  type="checkbox"
                  checked={exam.layoutConfig.duplex}
                  onChange={(e) => updateLayout({ duplex: e.target.checked })}
                />
                Frente e Verso Automático (página par)
              </label>
            </div>

            <div className="flex justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActiveStep(2)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                ← Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveStep(4);
                  void handleGenerate("preview");
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                Avançar para Visualização e PDF
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Etapa 4: Visualizar e Baixar PDF */}
      {activeStep === 4 ? (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4 h-fit">
            <h3 className="text-sm font-bold text-slate-800">Impressão e Embaralhamento</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Turma Nominal ou Cópias Avulsas
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white"
              >
                <option value="">Cópias Avulsas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.studentCount} alunos)
                  </option>
                ))}
              </select>
            </div>

            {!classId ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Quantidade de Modelos
                </label>
                <NumericInput
                  value={variationCount}
                  min={1}
                  max={200}
                  step={1}
                  integer
                  showStepper
                  ariaLabel="Quantidade de Modelos"
                  onChange={setVariationCount}
                />
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Modo de Embaralhamento
              </label>
              <select
                value={randomizationMode}
                onChange={(e) => setRandomizationMode(e.target.value as RandomizationMode)}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-xs bg-white"
              >
                <option value="questions_and_items">Questões + Alternativas</option>
                <option value="full">Total (Questões + Alternativas + Itens V/F)</option>
                <option value="items_only">Somente Alternativas</option>
                <option value="none">Sem Embaralhar</option>
              </select>
            </div>

            {genStatus ? (
              <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs">
                {genStatus}
              </div>
            ) : null}

            {genError ? (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                {genError}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setActiveStep(3)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
              >
                ← Diagramação
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate("preview")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
              >
                <Eye className="w-4 h-4" />
                Atualizar Pré-visualização
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate("compile")}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {generating ? "Gerando PDF..." : "Baixar PDF da Prova"}
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 bg-slate-100 rounded-xl border border-slate-200 p-4 flex flex-col items-center justify-center min-h-[500px] gap-3">
            {previewPages.length > 0 ? (
              <>
                <div className="w-full flex items-center justify-between text-xs text-slate-700 bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    disabled={previewPageIdx <= 0}
                    onClick={() => setPreviewPageIdx((i) => Math.max(0, i - 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40 font-semibold"
                  >
                    ← Anterior
                  </button>
                  <span className="font-semibold">
                    Página {previewPageIdx + 1} de {previewPages.length}
                    {totalPagesCount > previewPages.length ? ` (total ${totalPagesCount})` : ""}
                  </span>
                  <button
                    type="button"
                    disabled={previewPageIdx >= previewPages.length - 1}
                    onClick={() => setPreviewPageIdx((i) => Math.min(previewPages.length - 1, i + 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40 font-semibold"
                  >
                    Próxima →
                  </button>
                </div>
                <img
                  src={previewPages[previewPageIdx]}
                  alt={`Pré-visualização página ${previewPageIdx + 1}`}
                  className="max-h-[600px] w-auto rounded shadow-md border border-slate-300 bg-white"
                />
                {previewPages.length > 1 ? (
                  <div className="flex flex-wrap gap-2 justify-center">
                    {previewPages.map((pgSrc, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setPreviewPageIdx(idx)}
                        className={`p-1 rounded border ${
                          idx === previewPageIdx
                            ? "border-indigo-600 ring-2 ring-indigo-300 bg-white"
                            : "border-slate-300 bg-white opacity-70 hover:opacity-100"
                        }`}
                      >
                        <img src={pgSrc} alt={`Miniatura ${idx + 1}`} className="h-14 w-auto" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-xs text-slate-500 text-center max-w-xs">
                {generating
                  ? "Preparando a visualização da prova..."
                  : "Clique em Atualizar Pré-visualização para ver como a prova ficará impressa."}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </TeacherShell>
  );
}
