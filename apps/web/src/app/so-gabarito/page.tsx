"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Download, ImagePlus, Trash2 } from "lucide-react";
import { distributeExamScores, LAYOUT_PRESETS, type LayoutPresetId } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { NumericInput } from "@/components/NumericInput";
import { compressImageUnderLimit } from "@/lib/imageCompression";
import type { ClassDTO } from "@/lib/types";

interface KeyRow {
  order: number;
  type: "mc" | "tf";
  points: number;
  nItems: number;
  correctIndex: number;
  tfKey: boolean[];
}

export default function SoGabaritoPage() {
  const [title, setTitle] = useState("Cartão-Resposta Simulado");
  const [preset, setPreset] = useState<LayoutPresetId>("ultra_compact");
  const [cardsPerPage, setCardsPerPage] = useState<1 | 2 | 4>(2);
  const [paperSize, setPaperSize] = useState<"a4" | "letter" | "legal" | "a5">("a4");
  const [classes, setClasses] = useState<Array<ClassDTO & { studentCount: number }>>([]);
  const [classId, setClassId] = useState("");
  const [copiesCount, setCopiesCount] = useState(4);
  const [customHeaderBase64, setCustomHeaderBase64] = useState<string | null>(null);
  const [headerSizeKb, setHeaderSizeKb] = useState<number | null>(null);
  const [rows, setRows] = useState<KeyRow[]>(() =>
    Array.from({ length: 5 }, (_, idx) => ({
      order: idx + 1,
      type: "mc",
      points: 2,
      nItems: 5,
      correctIndex: 0,
      tfKey: [true, false, true],
    })),
  );
  const [loading, setLoading] = useState(false);
  const [resultInfo, setResultInfo] = useState("");
  const [createdJobId, setCreatedJobId] = useState<string | null>(null);
  const [quickKeyInput, setQuickKeyInput] = useState("");
  const [quickKeyFeedback, setQuickKeyFeedback] = useState("");
  const [targetTotalScore, setTargetTotalScore] = useState(10);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    void fetch("/api/engine/warmup").catch(() => {});
    void fetch("/api/classes")
      .then((r) => (r.ok ? r.json() : { classes: [] }))
      .then((d: { classes: Array<ClassDTO & { studentCount: number }> }) => setClasses(d.classes));
  }, []);

  function updateCount(nextCount: number) {
    const clamped = Math.max(1, Math.min(60, nextCount));
    setRows((prev) => {
      if (clamped <= prev.length) return prev.slice(0, clamped);
      const extra: KeyRow[] = Array.from({ length: clamped - prev.length }, (_, i) => ({
        order: prev.length + i + 1,
        type: "mc",
        points: 1,
        nItems: 5,
        correctIndex: 0,
        tfKey: [true, false, true],
      }));
      return [...prev, ...extra];
    });
  }

  async function handleHeaderImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg("");
    try {
      const compressed = await compressImageUnderLimit(file);
      setCustomHeaderBase64(compressed.dataUri);
      setHeaderSizeKb(compressed.sizeKb);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Falha ao processar imagem de cabeçalho.");
    }
  }

  function handleApplyQuickKey() {
    // Strip leading question numbers like "1.A 2)B" before reading letters A-H
    const cleaned = quickKeyInput.replace(/\b\d+\s*[.):-]?\s*/g, " ").toUpperCase();
    const matches = cleaned.match(/[A-H]/g) ?? [];
    if (matches.length === 0) {
      setQuickKeyFeedback("Nenhuma letra de A até H encontrada.");
      return;
    }

    const capped = matches.slice(0, 60);
    setRows((prev) => {
      let base = [...prev];
      if (capped.length > base.length && base.every((r) => r.type === "mc")) {
        const extra: KeyRow[] = Array.from({ length: capped.length - base.length }, (_, i) => ({
          order: base.length + i + 1,
          type: "mc",
          points: base[base.length - 1]?.points ?? 1,
          nItems: 5,
          correctIndex: 0,
          tfKey: [true, false, true],
        }));
        base = [...base, ...extra];
      }

      let cursor = 0;
      return base.map((row) => {
        if (row.type !== "mc" || cursor >= capped.length) return row;
        const letter = capped[cursor++]!;
        const idx = letter.charCodeAt(0) - 65;
        return {
          ...row,
          nItems: Math.max(row.nItems, idx + 1),
          correctIndex: idx,
        };
      });
    });

    const mcCount = rows.every((r) => r.type === "mc")
      ? capped.length
      : Math.min(capped.length, rows.filter((r) => r.type === "mc").length);
    setQuickKeyFeedback(`Gabarito aplicado em ${mcCount} ${mcCount === 1 ? "questão" : "questões"}.`);
  }

  function handleDistributeScores() {
    const result = distributeExamScores({
      targetTotal: targetTotalScore,
      mode: "target_auto",
      items: rows.map((r) => ({ id: String(r.order), points: r.points, locked: false })),
    });
    const byOrder = new Map(result.items.map((it) => [it.id, it.points]));
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        points: byOrder.get(String(row.order)) ?? row.points,
      })),
    );
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg("");
    setCreatedJobId(null);
    setResultInfo("Acordando motor PDF...");
    try {
      const res = await fetch("/api/answer-sheets/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          preset,
          cardsPerPage,
          paperSize,
          classId: classId || null,
          copiesCount,
          header: {
            customHeaderBase64,
          },
          questions: rows.map((r) => ({
            order: r.order,
            type: r.type,
            points: r.points,
            nItems: r.nItems,
            correctIndex: r.correctIndex,
            tfKey: r.tfKey.slice(0, r.nItems),
          })),
        }),
      });
      const data = (await res.json()) as {
        pdfBase64?: string;
        pageCount?: number;
        job?: { id: string; publicJobCode: string };
        error?: string;
      };
      if (!res.ok || !data.pdfBase64) {
        setResultInfo("");
        setErrorMsg(data.error || "Erro ao gerar cartão-resposta (verifique se o Exam Engine está rodando).");
        return;
      }

      const bytes = Uint8Array.from(atob(data.pdfBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `so-gabarito-${data.job?.publicJobCode || "lote"}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setCreatedJobId(data.job?.id ?? null);
      setResultInfo(
        `Cartões gerados com sucesso (${data.pageCount ?? 1} página(s)) no modo ${LAYOUT_PRESETS[preset].label} — Código: ${data.job?.publicJobCode}. Disponível em Correções.`,
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <TeacherShell
      title="Modo Só Gabarito"
      subtitle="Imprima 1, 2 ou 4 cartões-resposta por folha para corrigir rapidamente pela câmera do celular."
    >
      <form onSubmit={handleGenerate} className="space-y-5">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-5 grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Título</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Modo de Impressão
            </label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as LayoutPresetId)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {Object.values(LAYOUT_PRESETS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Cartões por folha
            </label>
            <select
              value={cardsPerPage}
              onChange={(e) => setCardsPerPage(Number(e.target.value) as 1 | 2 | 4)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              <option value={1}>1 por folha</option>
              <option value={2}>2 por folha</option>
              <option value={4}>4 por folha</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Papel</label>
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as "a4" | "letter" | "legal" | "a5")}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              <option value="a4">A4</option>
              <option value="letter">Carta</option>
              <option value="legal">Ofício</option>
              <option value="a5">A5</option>
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Qtd. Questões (até 60)</label>
            <NumericInput
              value={rows.length}
              min={1}
              max={60}
              step={1}
              integer
              showStepper
              ariaLabel="Quantidade de questões"
              onChange={updateCount}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Modo Nominal (Turma) ou Avulso
            </label>
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              <option value="">Cartões Avulsos (vínculo na correção)</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Nominal: {c.name} ({c.studentCount} alunos)
                </option>
              ))}
            </select>
          </div>
          {!classId ? (
            <div className="sm:col-span-2 lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Qtd. Cartões Avulsos
              </label>
              <NumericInput
                value={copiesCount}
                min={1}
                max={200}
                step={1}
                integer
                showStepper
                ariaLabel="Quantidade de cartões avulsos"
                onChange={setCopiesCount}
              />
            </div>
          ) : null}

          <div className="sm:col-span-2 lg:col-span-6 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3">
            <label className="min-h-[44px] inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold cursor-pointer">
              <ImagePlus className="w-4 h-4 text-indigo-600" />
              {customHeaderBase64 ? "Trocar Cabeçalho em Imagem" : "Cabeçalho em Imagem (opcional)"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => void handleHeaderImageChange(e)}
                className="hidden"
              />
            </label>
            {customHeaderBase64 ? (
              <div className="flex items-center gap-2">
                <img
                  src={customHeaderBase64}
                  alt="Miniatura do cabeçalho"
                  className="h-10 w-auto rounded border border-slate-300 bg-white"
                />
                {headerSizeKb ? (
                  <span className="text-[11px] font-medium text-emerald-700">Imagem otimizada</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setCustomHeaderBase64(null);
                    setHeaderSizeKb(null);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">Gabarito Oficial</h3>
            <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full">
              Soma atual: {rows.reduce((acc, r) => acc + Number(r.points || 0), 0).toFixed(2)} pts
            </span>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-7 space-y-1">
              <label className="block text-xs font-semibold text-slate-700">
                Colar gabarito rápido (ex: ABCDE A B C...)
              </label>
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  type="text"
                  value={quickKeyInput}
                  onChange={(e) => setQuickKeyInput(e.target.value)}
                  placeholder="Cole as letras seguidas ou separadas por espaço/vírgula"
                  className="flex-1 min-w-0 min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono uppercase bg-white"
                />
                <button
                  type="button"
                  onClick={handleApplyQuickKey}
                  className="min-h-[44px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shrink-0"
                >
                  Aplicar gabarito
                </button>
              </div>
              {quickKeyFeedback ? (
                <p className="text-[11px] font-medium text-emerald-700">{quickKeyFeedback}</p>
              ) : null}
            </div>

            <div className="lg:col-span-5 flex flex-wrap sm:flex-nowrap items-end gap-2">
              <div className="flex-1 min-w-[110px]">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nota Total Alvo
                </label>
                <NumericInput
                  value={targetTotalScore}
                  min={0}
                  max={1000}
                  step={0.5}
                  ariaLabel="Nota Total Alvo"
                  onChange={setTargetTotalScore}
                  className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white"
                />
              </div>
              <button
                type="button"
                onClick={handleDistributeScores}
                className="min-h-[44px] px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
              >
                Dividir igualmente
              </button>
            </div>
          </div>
          {rows.map((r, idx) => (
            <div key={r.order} className="flex flex-wrap items-center gap-3 py-2 border-b border-slate-100">
              <span className="w-10 font-mono text-xs font-bold">Q.{r.order}</span>
              <select
                value={r.type}
                onChange={(e) => {
                  const t = e.target.value as "mc" | "tf";
                  setRows((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, type: t, nItems: t === "mc" ? 5 : 3 } : row,
                    ),
                  );
                }}
                className="border border-slate-300 rounded px-2 py-1 text-xs"
              >
                <option value="mc">Múltipla Escolha</option>
                <option value="tf">V / F</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span>Pontos:</span>
                <NumericInput
                  value={r.points}
                  min={0}
                  max={1000}
                  step={0.25}
                  ariaLabel={`Pontos da questão ${r.order}`}
                  title="Pontuação"
                  onChange={(p) =>
                    setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, points: p } : row)))
                  }
                  className="w-16 min-h-[44px] border border-slate-300 rounded px-2 py-1 text-xs text-slate-900 bg-white"
                />
              </label>
              {r.type === "mc" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {Array.from({ length: r.nItems }, (_, optIdx) => (
                    <button
                      key={optIdx}
                      type="button"
                      onClick={() =>
                        setRows((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, correctIndex: optIdx } : row)),
                        )
                      }
                      className={`min-w-[44px] min-h-[44px] rounded-full text-xs font-bold border ${
                        r.correctIndex === optIdx
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-300"
                      }`}
                    >
                      {String.fromCharCode(65 + optIdx)}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {Array.from({ length: r.nItems }, (_, subIdx) => (
                    <button
                      key={subIdx}
                      type="button"
                      onClick={() =>
                        setRows((prev) =>
                          prev.map((row, i) => {
                            if (i !== idx) return row;
                            const nextTf = [...row.tfKey];
                            nextTf[subIdx] = !nextTf[subIdx];
                            return { ...row, tfKey: nextTf };
                          }),
                        )
                      }
                      className={`min-w-[44px] min-h-[44px] px-2.5 py-1.5 rounded-lg text-xs font-bold border ${
                        r.tfKey[subIdx]
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-amber-600 text-white border-amber-600"
                      }`}
                    >
                      {String.fromCharCode(97 + subIdx)}:{r.tfKey[subIdx] ? "V" : "F"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {errorMsg ? (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">{errorMsg}</div>
        ) : null}
        {resultInfo ? (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex flex-wrap items-center justify-between gap-2">
            <span>{resultInfo}</span>
            {createdJobId ? (
              <Link
                href={`/correcoes/${createdJobId}`}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shrink-0"
              >
                Ir para Correções deste Lote
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : null}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          {loading ? "Compilando Cartões..." : "Gerar PDF Só Gabarito"}
        </button>
      </form>
    </TeacherShell>
  );
}
