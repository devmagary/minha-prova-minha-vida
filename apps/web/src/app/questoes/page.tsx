"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Plus, Search, Trash2, Edit3, X } from "lucide-react";
import type { QuestionLevel, QuestionOption, QuestionType, RichTextDoc } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
import { MathPreview } from "@/components/MathPreview";
import { RichTextEditor } from "@/components/RichTextEditor";
import type { QuestionDTO } from "@/lib/types";

const TYPE_LABEL: Record<QuestionType, string> = {
  mc: "Múltipla Escolha",
  tf: "Verdadeiro / Falso",
  open: "Discursiva",
};

const LEVEL_LABEL: Record<QuestionLevel, string> = {
  fundamental: "Fundamental",
  medio: "Ensino Médio",
  tecnico: "Técnico",
  superior: "Superior",
};

function makeEmptyOptions(type: QuestionType): QuestionOption[] {
  if (type === "open") return [];
  if (type === "tf") {
    return [
      { id: crypto.randomUUID(), text: "Afirmativa 1", isCorrect: true },
      { id: crypto.randomUUID(), text: "Afirmativa 2", isCorrect: false },
    ];
  }
  return Array.from({ length: 5 }, (_, idx) => ({
    id: crypto.randomUUID(),
    text: `Alternativa ${String.fromCharCode(65 + idx)}`,
    isCorrect: idx === 0,
  }));
}

export default function QuestoesPage() {
  const [questions, setQuestions] = useState<QuestionDTO[]>([]);
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState("");
  const [filterLevel, setFilterLevel] = useState("");
  const [filterScope, setFilterScope] = useState<"mine" | "group">("mine");
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [qType, setQType] = useState<QuestionType>("mc");
  const [qLevel, setQLevel] = useState<QuestionLevel>("medio");
  const [qSubject, setQSubject] = useState("Matemática");
  const [qCourse, setQCourse] = useState("Ensino Médio");
  const [stemText, setStemText] = useState("");
  const [stemDoc, setStemDoc] = useState<RichTextDoc>({ type: "doc", content: [] });
  const [options, setOptions] = useState<QuestionOption[]>(makeEmptyOptions("mc"));
  const [discursiveLines, setDiscursiveLines] = useState(4);
  const [drawingBoxLines, setDrawingBoxLines] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const knownSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const q of questions) {
      for (const s of q.subjects) {
        const clean = s.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!map.has(key)) map.set(key, clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [questions]);

  async function loadQuestions() {
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (filterType) params.set("type", filterType);
    if (filterLevel) params.set("level", filterLevel);
    params.set("scope", filterScope);
    const res = await fetch(`/api/questions?${params.toString()}`);
    if (res.ok) {
      const data = (await res.json()) as { questions: QuestionDTO[] };
      setQuestions(data.questions);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadQuestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterType, filterLevel, filterScope]);

  function openNewModal() {
    setEditingId(null);
    setQType("mc");
    setQLevel("medio");
    setQSubject("Matemática");
    setQCourse("Ensino Médio");
    setStemText("");
    setStemDoc({ type: "doc", content: [{ type: "paragraph", content: [] }] });
    setOptions(makeEmptyOptions("mc"));
    setDiscursiveLines(4);
    setDrawingBoxLines(0);
    setErrorMsg("");
    setModalOpen(true);
  }

  function openEditModal(q: QuestionDTO) {
    setEditingId(q.id);
    setQType(q.type);
    setQLevel(q.level);
    setQSubject(q.subjects.join(", "));
    setQCourse(q.courses.join(", "));
    setStemText(q.stemText);
    setStemDoc(q.stemDoc);
    setOptions(q.options.length > 0 ? q.options : makeEmptyOptions(q.type));
    setDiscursiveLines(q.discursiveLines);
    setDrawingBoxLines(q.drawingBoxLines);
    setErrorMsg("");
    setModalOpen(true);
  }

  function handleTypeSwitch(nextType: QuestionType) {
    setQType(nextType);
    if (nextType === "open") {
      setOptions([]);
    } else if (nextType === "mc") {
      setOptions((prev) =>
        prev.length >= 2 && prev.length <= 8
          ? prev.map((o, i) => ({ ...o, isCorrect: i === 0 }))
          : makeEmptyOptions("mc"),
      );
    } else {
      setOptions((prev) =>
        prev.length >= 1 && prev.length <= 8 ? prev : makeEmptyOptions("tf"),
      );
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg("");
    const payload = {
      type: qType,
      language: "pt-BR",
      level: qLevel,
      subjects: qSubject
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      courses: qCourse
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      stemText: stemText.trim(),
      stemDoc,
      options: qType === "open" ? [] : options,
      discursiveLines: qType === "open" ? discursiveLines : 0,
      drawingBoxLines: qType === "open" ? drawingBoxLines : 0,
    };

    try {
      const res = await fetch(editingId ? `/api/questions/${editingId}` : "/api/questions", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || "Erro ao salvar questão.");
        return;
      }
      setModalOpen(false);
      await loadQuestions();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Remover esta questão do banco privado?")) return;
    await fetch(`/api/questions/${id}`, { method: "DELETE" });
    await loadQuestions();
  }

  return (
    <TeacherShell
      title="Banco Privado de Questões"
      subtitle="Cadastre questões de Múltipla Escolha, Verdadeiro/Falso e Discursivas com fórmulas matemáticas e imagens."
      actions={
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center gap-2 min-h-[44px] bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
        >
          <Plus className="w-4 h-4" />
          Nova Questão
        </button>
      }
    >
      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-5 flex flex-wrap gap-3 items-center">
        <div className="w-full sm:flex-1 sm:min-w-[220px] flex items-center gap-2 border border-slate-300 rounded-lg px-3 min-h-[44px]">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void loadQuestions();
            }}
            placeholder="Buscar por código, enunciado ou disciplina..."
            className="w-full text-sm outline-none"
          />
        </div>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">Todos os tipos</option>
          <option value="mc">Múltipla Escolha</option>
          <option value="tf">Verdadeiro / Falso</option>
          <option value="open">Discursiva</option>
        </select>
        <select
          value={filterLevel}
          onChange={(e) => setFilterLevel(e.target.value)}
          className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
        >
          <option value="">Todos os níveis</option>
          <option value="fundamental">Fundamental</option>
          <option value="medio">Ensino Médio</option>
          <option value="tecnico">Técnico</option>
          <option value="superior">Superior</option>
        </select>
        <button
          type="button"
          onClick={() => void loadQuestions()}
          className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
        >
          Filtrar
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          onClick={() => setFilterScope("mine")}
          className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold border ${
            filterScope === "mine"
              ? "bg-indigo-600 text-white border-indigo-600"
              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
          }`}
        >
          Minhas Questões
        </button>
        <button
          type="button"
          onClick={() => setFilterScope("group")}
          className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-semibold border ${
            filterScope === "group"
              ? "bg-indigo-600 text-white border-indigo-600"
              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
          }`}
        >
          Compartilhadas em Grupo
        </button>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500 py-8 text-center">Carregando questões...</div>
      ) : questions.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Nenhuma questão encontrada. Clique em &quot;Nova Questão&quot; para começar.
        </div>
      ) : (
        <div className="grid gap-4">
          {questions.map((q) => (
            <div key={q.id} className="bg-white rounded-xl border border-slate-200 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                    {q.shortCode}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                    {TYPE_LABEL[q.type]}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    {LEVEL_LABEL[q.level]}
                  </span>
                  {q.subjects.map((sub) => (
                    <span
                      key={sub}
                      className="text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-700"
                    >
                      {sub}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(q)}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                    title="Editar"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(q.id)}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                    title="Excluir"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="text-sm text-slate-900 mb-3">
                <MathPreview text={q.stemText} />
              </div>

              {q.options.length > 0 ? (
                <div className="grid sm:grid-cols-2 gap-1.5 text-xs">
                  {q.options.map((opt, idx) => (
                    <div
                      key={opt.id}
                      className={`px-2.5 py-1.5 rounded border ${
                        opt.isCorrect
                          ? "bg-emerald-50 border-emerald-200 text-emerald-900 font-medium"
                          : "bg-slate-50 border-slate-200 text-slate-700"
                      }`}
                    >
                      <span className="font-bold mr-1.5">
                        {q.type === "mc"
                          ? `${String.fromCharCode(97 + idx)})`
                          : opt.isCorrect
                            ? "(V)"
                            : "(F)"}
                      </span>
                      <MathPreview text={opt.text} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">
                  Discursiva: {q.discursiveLines} linhas de texto · {q.drawingBoxLines} linhas na caixa de desenho
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {modalOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-2xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-lg font-bold">
                {editingId ? "Editar Questão" : "Nova Questão Privada"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Tipo</label>
                  <select
                    value={qType}
                    onChange={(e) => handleTypeSwitch(e.target.value as QuestionType)}
                    className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
                  >
                    <option value="mc">Múltipla Escolha</option>
                    <option value="tf">Verdadeiro / Falso</option>
                    <option value="open">Discursiva</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Nível</label>
                  <select
                    value={qLevel}
                    onChange={(e) => setQLevel(e.target.value as QuestionLevel)}
                    className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
                  >
                    <option value="fundamental">Fundamental</option>
                    <option value="medio">Ensino Médio</option>
                    <option value="tecnico">Técnico</option>
                    <option value="superior">Superior</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Disciplina(s)
                  </label>
                  <input
                    type="text"
                    list="mpmv-subjects-list"
                    value={qSubject}
                    onChange={(e) => setQSubject(e.target.value)}
                    placeholder="Ex: Matemática, Álgebra"
                    className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
                  />
                  <datalist id="mpmv-subjects-list">
                    {knownSubjects.map((sub) => (
                      <option key={sub} value={sub} />
                    ))}
                  </datalist>
                  {knownSubjects.length > 0 ? (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {knownSubjects.slice(0, 6).map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => {
                            const current = qSubject
                              .split(",")
                              .map((x) => x.trim())
                              .filter(Boolean);
                            if (!current.some((x) => x.toLowerCase() === sub.toLowerCase())) {
                              setQSubject([...current, sub].join(", "));
                            }
                          }}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                        >
                          + {sub}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Curso(s)</label>
                  <input
                    type="text"
                    value={qCourse}
                    onChange={(e) => setQCourse(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Enunciado da Questão (texto, fórmulas e imagens)
                </label>
                <RichTextEditor
                  key={editingId || "new"}
                  initialDoc={stemDoc}
                  initialText={stemText}
                  onChange={(doc, txt) => {
                    setStemDoc(doc);
                    setStemText(txt);
                  }}
                />
                {stemText ? (
                  <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <span className="font-semibold text-slate-500 mr-2">Pré-visualização:</span>
                    <MathPreview text={stemText} />
                  </div>
                ) : null}
              </div>

              {qType === "open" ? (
                <div className="grid sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Linhas de texto pautadas (0–50): {discursiveLines}
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      value={discursiveLines}
                      onChange={(e) => setDiscursiveLines(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Caixa de desenho / cálculo (0–50 linhas): {drawingBoxLines}
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      value={drawingBoxLines}
                      onChange={(e) => setDrawingBoxLines(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      {qType === "mc"
                        ? "Alternativas (2–8) — selecione 1 correta:"
                        : "Afirmativas V/F (1–8) — marque as Verdadeiras:"}
                    </span>
                    <button
                      type="button"
                      disabled={options.length >= 8}
                      onClick={() =>
                        setOptions((prev) => [
                          ...prev,
                          { id: crypto.randomUUID(), text: "", isCorrect: false },
                        ])
                      }
                      className="text-xs font-semibold text-indigo-600 hover:underline disabled:opacity-40"
                    >
                      + Adicionar item
                    </button>
                  </div>

                  {options.map((opt, idx) => (
                    <div key={opt.id} className="flex items-center gap-2">
                      <input
                        type={qType === "mc" ? "radio" : "checkbox"}
                        name="correct-option"
                        checked={opt.isCorrect}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setOptions((prev) =>
                            prev.map((o, i) => {
                              if (qType === "mc") return { ...o, isCorrect: i === idx };
                              return i === idx ? { ...o, isCorrect: checked } : o;
                            }),
                          );
                        }}
                      />
                      <span className="w-6 text-xs font-bold text-slate-600">
                        {String.fromCharCode(97 + idx)})
                      </span>
                      <input
                        type="text"
                        required
                        value={opt.text}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOptions((prev) =>
                            prev.map((o, i) => (i === idx ? { ...o, text: val } : o)),
                          );
                        }}
                        className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm"
                      />
                      {options.length > (qType === "mc" ? 2 : 1) ? (
                        <button
                          type="button"
                          onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {errorMsg ? (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                  {errorMsg}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "Salvando..." : "Salvar Questão"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </TeacherShell>
  );
}
