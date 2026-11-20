"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Download,
  Eye,
  Lock,
  Plus,
  Printer,
  Save,
  Sliders,
  Trash2,
  Unlock,
  X,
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
import type { ClassDTO, ExamDTO, ExamQuestionItemDTO, QuestionDTO } from "@/lib/types";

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

export default function ExamBuilderPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [exam, setExam] = useState<ExamDTO | null>(null);
  const [bank, setBank] = useState<QuestionDTO[]>([]);
  const [classes, setClasses] = useState<Array<ClassDTO & { studentCount: number }>>([]);
  const [bankFilter, setBankFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  // Modal Impressao & Preview
  const [printOpen, setPrintOpen] = useState(false);
  const [classId, setClassId] = useState("");
  const [variationCount, setVariationCount] = useState(4);
  const [randomizationMode, setRandomizationMode] =
    useState<RandomizationMode>("questions_and_items");
  const [previewPng, setPreviewPng] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");

  useEffect(() => {
    void Promise.all([
      fetch(`/api/exams/${params.id}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/questions").then((r) => (r.ok ? r.json() : { questions: [] })),
      fetch("/api/classes").then((r) => (r.ok ? r.json() : { classes: [] })),
    ]).then(([examData, bankData, classData]) => {
      if (examData?.exam) setExam(examData.exam as ExamDTO);
      setBank((bankData?.questions || []) as QuestionDTO[]);
      setClasses((classData?.classes || []) as Array<ClassDTO & { studentCount: number }>);
    });
  }, [params.id]);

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
    if (!exam) return;
    if (exam.items.some((it) => it.questionId === q.id)) return;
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

  async function saveExam(silent = false): Promise<boolean> {
    if (!exam) return false;
    setSaving(true);
    try {
      const res = await fetch(`/api/exams/${exam.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: exam.title,
          gradingMode: exam.gradingMode,
          targetTotalScore: exam.targetTotalScore,
          tfScoringMode: exam.tfScoringMode,
          headerConfig: exam.headerConfig,
          layoutConfig: exam.layoutConfig,
          items: exam.items,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { exam: ExamDTO };
        setExam(data.exam);
        if (!silent) setStatusMsg("Avaliação salva.");
        return true;
      }
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleGenerate(action: "preview" | "compile") {
    if (!exam) return;
    setGenerating(true);
    setGenError("");
    try {
      await saveExam(true);
      const res = await fetch(`/api/exams/${exam.id}/generate`, {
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
        pdfBase64?: string;
        pageCount?: number;
        compileMs?: number;
        job?: { id: string; publicJobCode: string };
        error?: string;
      };
      if (!res.ok) {
        setGenError(data.error || "Erro ao comunicar com o Exam Engine.");
        return;
      }
      if (action === "preview" && data.base64Png) {
        setPreviewPng(data.base64Png);
      } else if (action === "compile" && data.pdfBase64) {
        const bytes = Uint8Array.from(atob(data.pdfBase64), (c) => c.charCodeAt(0));
        const blob = new Blob([bytes], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${data.job?.publicJobCode || "prova"}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMsg(
          `PDF gerado (${data.pageCount} pág., ${data.compileMs}ms) — Lote ${data.job?.publicJobCode}.`,
        );
        if (data.job?.id) {
          setPrintOpen(false);
        }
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
      subtitle="Monte questões, configure Nota Alvo com cadeado e personalize fontes, margens (0,5 cm) e papel."
      actions={
        <>
          <button
            type="button"
            onClick={() => router.push("/avaliacoes")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-100"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </button>
          <button
            type="button"
            onClick={() => void saveExam()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Save className="w-4 h-4" />
            {saving ? "Salvando..." : "Salvar"}
          </button>
          <button
            type="button"
            onClick={() => {
              setPrintOpen(true);
              void handleGenerate("preview");
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
          >
            <Printer className="w-4 h-4" />
            Configurar PDF & Gerar
          </button>
        </>
      }
    >
      {statusMsg ? (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex justify-between">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg("")} className="underline">
            Fechar
          </button>
        </div>
      ) : null}

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div className="lg:col-span-2">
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
          <input
            type="number"
            step="0.5"
            min={0}
            value={exam.targetTotalScore}
            onChange={(e) => {
              const nextTarget = Math.max(0, Number(e.target.value));
              setExam({
                ...exam,
                targetTotalScore: nextTarget,
                items: applyScoreDistribution(exam.items, nextTarget, exam.gradingMode),
              });
            }}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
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
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
          Atenção: as questões travadas somam {scoreDist.currentTotal.toFixed(2)} pts e excedem a
          Nota Alvo ({scoreDist.targetTotal.toFixed(2)} pts) em {scoreDist.overflowBy.toFixed(2)} pts.
        </div>
      ) : null}

      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">Banco de Questões</h3>
            <span className="text-xs text-slate-500">{filteredBank.length} itens</span>
          </div>
          <input
            type="text"
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
            placeholder="Filtrar banco..."
            className="w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
          />
          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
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
                    className="shrink-0 p-1.5 rounded-lg bg-indigo-600 text-white disabled:bg-slate-200 disabled:text-slate-400"
                    title={added ? "Já adicionada" : "Adicionar na prova"}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-800">
                Questões Selecionadas ({exam.items.length})
              </h3>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700">
                Soma atual: {(scoreDist?.currentTotal ?? 0).toFixed(2)} pts
              </span>
            </div>

            {exam.items.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Adicione questões do painel à esquerda para montar a avaliação.
              </p>
            ) : (
              <div className="space-y-2.5">
                {exam.items.map((it, idx) => (
                  <div
                    key={it.questionId}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-bold text-slate-800">Q.{idx + 1}</span>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100">
                          {it.question?.shortCode || it.questionId.slice(0, 6)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 line-clamp-2">
                        <MathPreview text={it.question?.stemText || ""} />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        step="0.25"
                        min={0}
                        value={it.points}
                        onChange={(e) => updateItemScore(it.questionId, Number(e.target.value))}
                        className="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono text-right"
                      />
                      <button
                        type="button"
                        onClick={() => toggleItemLock(it.questionId)}
                        className={`p-1.5 rounded-lg border ${
                          it.pointsLocked
                            ? "bg-amber-50 border-amber-300 text-amber-700"
                            : "bg-slate-50 border-slate-200 text-slate-500"
                        }`}
                        title={
                          it.pointsLocked
                            ? "Nota travada (clique para destravar)"
                            : "Nota automática (clique para travar com cadeado)"
                        }
                      >
                        {it.pointsLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQuestionFromExam(it.questionId)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                        title="Remover da prova"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-800">Cabeçalho da Prova</h3>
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
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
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
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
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
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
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
                className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm"
              />
            </div>
          </div>
        </div>
      </div>

      {printOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-6xl max-h-[94vh] overflow-y-auto shadow-2xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-5">
              <div className="flex items-center gap-2">
                <Sliders className="w-5 h-5 text-indigo-600" />
                <h3 className="text-lg font-bold">Configuração Tipográfica, 5 Modos & Preview PDF</h3>
              </div>
              <button
                type="button"
                onClick={() => setPrintOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Modo de Impressão (5 presets)
                  </label>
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
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Fonte
                    </label>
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
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Tamanho do Papel
                    </label>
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
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Colunas / Idioma dos Rótulos
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={exam.layoutConfig.columns}
                        onChange={(e) => updateLayout({ columns: Number(e.target.value) as 1 | 2 })}
                        className="flex-1 border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white"
                      >
                        <option value={1}>1 Coluna</option>
                        <option value={2}>2 Colunas</option>
                      </select>
                      <select
                        value={exam.layoutConfig.examLanguage}
                        onChange={(e) =>
                          updateLayout({ examLanguage: e.target.value as (typeof EXAM_LANGUAGES)[number] })
                        }
                        className="flex-1 border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white"
                      >
                        <option value="pt-BR">PT-BR</option>
                        <option value="en">EN</option>
                        <option value="es">ES</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  {(["top", "right", "bottom", "left"] as const).map((side) => (
                    <div key={side}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1 capitalize">
                        Margem {side} (cm)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={0.4}
                        max={4}
                        value={exam.layoutConfig.marginsCm[side]}
                        onChange={(e) =>
                          updateLayout({
                            marginsCm: {
                              ...exam.layoutConfig.marginsCm,
                              [side]: Math.max(0.4, Math.min(4, Number(e.target.value))),
                            },
                          })
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                      />
                    </div>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Posição do Gabarito OMR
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
                  <div className="flex items-end pb-1.5">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exam.layoutConfig.duplex}
                        onChange={(e) => updateLayout({ duplex: e.target.checked })}
                      />
                      Frente e Verso Automático (página par entre variações)
                    </label>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-3 border-t border-slate-200 pt-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Turma (Nominal) / Avulsa
                    </label>
                    <select
                      value={classId}
                      onChange={(e) => setClassId(e.target.value)}
                      className="w-full border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white"
                    >
                      <option value="">Cópias Avulsas</option>
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.studentCount})
                        </option>
                      ))}
                    </select>
                  </div>
                  {!classId ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Qtd. Variações
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={variationCount}
                        onChange={(e) => setVariationCount(Math.max(1, Number(e.target.value)))}
                        className="w-full border border-slate-300 rounded-lg px-2 py-2 text-xs"
                      />
                    </div>
                  ) : null}
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Embaralhamento
                    </label>
                    <select
                      value={randomizationMode}
                      onChange={(e) => setRandomizationMode(e.target.value as RandomizationMode)}
                      className="w-full border border-slate-300 rounded-lg px-2 py-2 text-xs bg-white"
                    >
                      <option value="questions_and_items">Questões + Alternativas MC</option>
                      <option value="full">Total (Questões + MC + Itens V/F)</option>
                      <option value="items_only">Somente Alternativas</option>
                      <option value="none">Sem Embaralhar</option>
                    </select>
                  </div>
                </div>

                {genError ? (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                    {genError}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => void handleGenerate("preview")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    <Eye className="w-4 h-4" />
                    Atualizar Preview
                  </button>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => void handleGenerate("compile")}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    {generating ? "Compilando Typst..." : "Compilar e Baixar PDF"}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 bg-slate-100 rounded-xl border border-slate-200 p-4 flex flex-col items-center justify-center min-h-[460px]">
                {previewPng ? (
                  <img
                    src={previewPng}
                    alt="Preview da 1ª página"
                    className="max-h-[600px] w-auto rounded shadow-md border border-slate-300 bg-white"
                  />
                ) : (
                  <p className="text-xs text-slate-500 text-center max-w-xs">
                    {generating
                      ? "Renderizando preview via Exam Engine Typst..."
                      : "Clique em Atualizar Preview para visualizar a 1ª página com as margens e fonte escolhidas."}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </TeacherShell>
  );
}
