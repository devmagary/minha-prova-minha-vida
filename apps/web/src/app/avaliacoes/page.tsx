"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Plus, ArrowRight, Trash2 } from "lucide-react";
import { LAYOUT_PRESETS, type LayoutPresetId } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import type { ExamDTO } from "@/lib/types";

export default function AvaliacoesPage() {
  const router = useRouter();
  const [exams, setExams] = useState<ExamDTO[]>([]);
  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState<LayoutPresetId>("ultra_compact");
  const [creating, setCreating] = useState(false);

  async function loadExams() {
    const res = await fetch("/api/exams");
    if (res.ok) {
      const data = (await res.json()) as { exams: ExamDTO[] };
      setExams(data.exams);
    }
  }

  useEffect(() => {
    void loadExams();
  }, []);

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

  async function handleDeleteExam(id: string, examTitle: string) {
    if (!confirm(`Excluir a avaliação "${examTitle}"? Lotes já impressos/corrigidos serão preservados.`)) {
      return;
    }
    const res = await fetch(`/api/exams/${id}`, { method: "DELETE" });
    if (res.ok) {
      await loadExams();
    }
  }

  return (
    <TeacherShell
      title="Avaliações"
      subtitle="Monte avaliações com Nota Alvo + Cadeado, embaralhamento determinístico e 5 modos de impressão PDF."
    >
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-xl border border-slate-200 p-4 mb-6 flex flex-wrap items-end gap-3"
      >
        <div className="flex-1 min-w-[220px]">
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Título da Nova Avaliação
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Prova Bimestral de Cálculo I"
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Preset Inicial de Diagramação
          </label>
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as LayoutPresetId)}
            className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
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
          className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          Criar e Montar
        </button>
      </form>

      <div className="grid md:grid-cols-2 gap-4">
        {exams.map((exam) => {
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
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {exam.layoutConfig.preset}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  {exam.items.length} questões · Total: {totalSum.toFixed(2)} pts · Alvo:{" "}
                  {exam.targetTotalScore.toFixed(2)} pts · Papel: {exam.layoutConfig.paperSize.toUpperCase()}
                </p>
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => void handleDeleteExam(exam.id, exam.title)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:bg-red-50 px-2 py-1 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Excluir
                </button>
                <Link
                  href={`/avaliacoes/${exam.id}`}
                  className="inline-flex items-center text-xs font-semibold text-indigo-600 hover:underline"
                >
                  Abrir Montador <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </TeacherShell>
  );
}
