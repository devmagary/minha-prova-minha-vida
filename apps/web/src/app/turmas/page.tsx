"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, ClipboardPaste, Edit3, Plus, Trash2, Upload, UserPlus, Users, X } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import type { ClassDTO, StudentDTO } from "@/lib/types";

export default function TurmasPage() {
  const [classes, setClasses] = useState<Array<ClassDTO & { studentCount: number }>>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [newClassName, setNewClassName] = useState("");
  const [newClassPeriod, setNewClassPeriod] = useState("2026.1");
  const [enrollment, setEnrollment] = useState("");
  const [fullName, setFullName] = useState("");
  const [pin, setPin] = useState("");
  const [feedback, setFeedback] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasting, setPasting] = useState(false);

  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState("");
  const [editClassPeriod, setEditClassPeriod] = useState("");

  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editStEnrollment, setEditStEnrollment] = useState("");
  const [editStName, setEditStName] = useState("");
  const [editStPin, setEditStPin] = useState("");

  const parsedPasteRows = useMemo(() => {
    const existingCodes = new Set(students.map((s) => s.enrollmentCode.toLowerCase()));
    const seenBatch = new Set<string>();
    const out: Array<{
      enrollmentCode: string;
      fullName: string;
      lookupPin?: string;
      status: "novo" | "atualiza" | "duplicado_lote";
    }> = [];

    for (const rawLine of pasteText.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const sep = line.includes("\t") ? "\t" : line.includes(";") ? ";" : ",";
      const parts = line.split(sep).map((p) => p.trim());
      let enrollmentCode = parts[0] || "";
      let fullName = parts[1] || "";
      const lookupPin = parts[2] || undefined;
      if (!enrollmentCode || !fullName) continue;
      // Ignora linha de cabecalho comum
      const p0Low = enrollmentCode.toLowerCase();
      const p1Low = fullName.toLowerCase();
      if (
        p0Low.includes("matricula") ||
        p0Low === "matrícula" ||
        p1Low.includes("matricula") ||
        p1Low === "matrícula" ||
        (p0Low.includes("nome") && p1Low.includes("matr"))
      ) {
        continue;
      }
      // Autodetecta ordem invertida (ex: "ANDRESSA CARDOSO SERRA\t202630860139")
      const looksLikeCode = (v: string) => /^\d[\d.\-/]*$/.test(v);
      const looksLikeName = (v: string) => /[a-zA-ZÀ-ÿ]/.test(v) && !/^\d+$/.test(v);
      if (looksLikeName(enrollmentCode) && looksLikeCode(fullName)) {
        const tmp = enrollmentCode;
        enrollmentCode = fullName;
        fullName = tmp;
      }
      const key = enrollmentCode.toLowerCase();
      let status: "novo" | "atualiza" | "duplicado_lote" = "novo";
      if (seenBatch.has(key)) status = "duplicado_lote";
      else if (existingCodes.has(key)) status = "atualiza";
      seenBatch.add(key);
      out.push({ enrollmentCode, fullName, lookupPin, status });
    }
    return out;
  }, [pasteText, students]);

  async function loadClasses() {
    const res = await fetch("/api/classes");
    if (res.ok) {
      const data = (await res.json()) as { classes: Array<ClassDTO & { studentCount: number }> };
      setClasses(data.classes);
      if (!selectedClassId && data.classes[0]) {
        setSelectedClassId(data.classes[0].id);
      }
    }
  }

  async function loadStudents(classId: string) {
    const res = await fetch(`/api/classes/${classId}/students`);
    if (res.ok) {
      const data = (await res.json()) as { students: StudentDTO[] };
      setStudents(data.students);
    }
  }

  useEffect(() => {
    void loadClasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedClassId) {
      void loadStudents(selectedClassId);
    }
  }, [selectedClassId]);

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    if (!newClassName.trim()) return;
    const res = await fetch("/api/classes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newClassName.trim(),
        period: newClassPeriod.trim(),
        institution: "",
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { classGroup: ClassDTO };
      setNewClassName("");
      setSelectedClassId(data.classGroup.id);
      await loadClasses();
    }
  }

  async function handleAddStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClassId || !enrollment.trim() || !fullName.trim()) return;
    setFeedback("");
    const res = await fetch(`/api/classes/${selectedClassId}/students`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enrollmentCode: enrollment.trim(),
        fullName: fullName.trim(),
        lookupPin: pin.trim() || null,
      }),
    });
    if (res.ok) {
      setEnrollment("");
      setFullName("");
      setPin("");
      setFeedback("Aluno adicionado com sucesso.");
      await Promise.all([loadStudents(selectedClassId), loadClasses()]);
    }
  }

  async function handlePasteImport() {
    if (!selectedClassId) return;
    const valid = parsedPasteRows.filter((r) => r.status !== "duplicado_lote");
    if (valid.length === 0) return;
    setPasting(true);
    setFeedback("");
    try {
      const res = await fetch(`/api/classes/${selectedClassId}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          students: valid.map((r) => ({
            enrollmentCode: r.enrollmentCode,
            fullName: r.fullName,
            lookupPin: r.lookupPin,
          })),
        }),
      });
      const data = (await res.json()) as { importedCount?: number; error?: string };
      if (res.ok) {
        setFeedback(`${data.importedCount ?? valid.length} aluno(s) inserido(s)/atualizado(s) em massa.`);
        setPasteText("");
        setPasteOpen(false);
        await Promise.all([loadStudents(selectedClassId), loadClasses()]);
      } else {
        setFeedback(data.error || "Erro ao importar lista colada.");
      }
    } finally {
      setPasting(false);
    }
  }

  async function handleSaveClassEdit() {
    if (!editingClassId || !editClassName.trim()) return;
    const res = await fetch(`/api/classes/${editingClassId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editClassName.trim(),
        period: editClassPeriod.trim(),
      }),
    });
    if (res.ok) {
      setEditingClassId(null);
      setFeedback("Turma atualizada.");
      await loadClasses();
    }
  }

  async function handleDeleteClass(id: string, name: string) {
    if (!confirm(`Excluir a turma "${name}" e seus alunos sem correções vinculadas?`)) return;
    const res = await fetch(`/api/classes/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (selectedClassId === id) {
        setSelectedClassId(null);
        setStudents([]);
      }
      setFeedback("Turma removida.");
      await loadClasses();
    }
  }

  async function handleSaveStudentEdit() {
    if (!selectedClassId || !editingStudentId) return;
    setFeedback("");
    const res = await fetch(`/api/classes/${selectedClassId}/students/${editingStudentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enrollmentCode: editStEnrollment.trim(),
        fullName: editStName.trim(),
        lookupPin: editStPin.trim() || null,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback(data.error || "Erro ao editar aluno.");
      return;
    }
    setEditingStudentId(null);
    setFeedback("Aluno atualizado com sucesso.");
    await loadStudents(selectedClassId);
  }

  async function handleDeleteStudent(studentId: string, studentName: string) {
    if (!selectedClassId) return;
    if (!confirm(`Remover ou arquivar "${studentName}"?`)) return;
    const res = await fetch(`/api/classes/${selectedClassId}/students/${studentId}`, {
      method: "DELETE",
    });
    const data = (await res.json()) as { mode?: "deleted" | "archived" };
    if (res.ok) {
      setFeedback(
        data.mode === "archived"
          ? "Aluno arquivado para preservar histórico de provas corrigidas."
          : "Aluno removido da turma.",
      );
      await Promise.all([loadStudents(selectedClassId), loadClasses()]);
    }
  }

  async function handleBulkImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedClassId) return;
    setFeedback("");
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api/classes/${selectedClassId}/students`, {
      method: "POST",
      body: form,
    });
    const data = (await res.json()) as { importedCount?: number; error?: string };
    if (res.ok) {
      setFeedback(`${data.importedCount ?? 0} aluno(s) importado(s) da planilha.`);
      await Promise.all([loadStudents(selectedClassId), loadClasses()]);
    } else {
      setFeedback(data.error || "Falha ao importar planilha.");
    }
    e.target.value = "";
  }

  return (
    <TeacherShell
      title="Turmas e Alunos"
      subtitle="Cadastre suas turmas e importe listas de alunos (Excel ou CSV) para gerar provas com nome ou identificar depois."
    >
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="space-y-4">
          <form
            onSubmit={handleCreateClass}
            className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-800">Nova Turma</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Nome da turma</label>
              <input
                type="text"
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="Ex: 2º Ano B — Manhã"
                className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Ano / Período</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newClassPeriod}
                  onChange={(e) => setNewClassPeriod(e.target.value)}
                  placeholder="Ex: 2026.1"
                  className="flex-1 min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  Criar
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
            {classes.map((c) => (
              <div
                key={c.id}
                className={`px-4 py-3 transition-colors ${
                  selectedClassId === c.id ? "bg-indigo-50 border-l-4 border-indigo-600" : "hover:bg-slate-50"
                }`}
              >
                {editingClassId === c.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editClassName}
                      onChange={(e) => setEditClassName(e.target.value)}
                      className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={editClassPeriod}
                        onChange={(e) => setEditClassPeriod(e.target.value)}
                        placeholder="Período"
                        className="flex-1 border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveClassEdit()}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-emerald-600 text-white"
                        title="Salvar turma"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingClassId(null)}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-slate-200 text-slate-700"
                        title="Cancelar"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedClassId(c.id)}
                      className="flex-1 min-h-[44px] py-1 text-left"
                    >
                      <div className="font-semibold text-sm text-slate-900">{c.name}</div>
                      <div className="text-xs text-slate-500">{c.period || "Sem período"}</div>
                    </button>
                    <div className="flex items-center gap-1">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded bg-slate-100 text-slate-700">
                        <Users className="w-3.5 h-3.5" />
                        {c.studentCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingClassId(c.id);
                          setEditClassName(c.name);
                          setEditClassPeriod(c.period);
                        }}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                        title="Editar turma"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteClass(c.id, c.name)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="Excluir turma"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {selectedClassId ? (
            <>
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-slate-800">Adicionar Aluno ou Importar em Massa</h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPasteOpen((v) => !v)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      Colar Lista em Massa
                    </button>
                    <label className="min-h-[44px] inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Importar Planilha (Excel / CSV)
                      <input
                        type="file"
                        accept=".csv,.xlsx,.xls"
                        onChange={handleBulkImport}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {pasteOpen ? (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="text-xs text-slate-600">
                      Cole linhas do Excel, Google Sheets ou texto no formato{" "}
                      <span className="font-mono font-semibold">matricula;nome;pin</span> ou separado por Tab/vírgula:
                    </div>
                    <textarea
                      rows={4}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={"2026010;Carlos Eduardo;4321\n2026011;Mariana Souza"}
                      className="w-full border border-slate-300 rounded-lg p-2.5 text-xs font-mono bg-white"
                    />
                    {parsedPasteRows.length > 0 ? (
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Prévia: {parsedPasteRows.length} linha(s) detectada(s)
                        </div>
                        <div className="max-h-32 overflow-y-auto border border-slate-200 rounded bg-white divide-y divide-slate-100 text-xs">
                          {parsedPasteRows.map((row, idx) => (
                            <div key={`${row.enrollmentCode}-${idx}`} className="px-2.5 py-1 flex justify-between">
                              <span>
                                <span className="font-mono font-bold mr-2">{row.enrollmentCode}</span>
                                {row.fullName}
                                {row.lookupPin ? ` (PIN: ${row.lookupPin})` : ""}
                              </span>
                              <span
                                className={
                                  row.status === "duplicado_lote"
                                    ? "text-red-600 font-semibold"
                                    : row.status === "atualiza"
                                      ? "text-amber-700 font-semibold"
                                      : "text-emerald-700 font-semibold"
                                }
                              >
                                {row.status === "duplicado_lote"
                                  ? "Duplicado na lista (ignorado)"
                                  : row.status === "atualiza"
                                    ? "Atualiza existente"
                                    : "Novo"}
                              </span>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={pasting}
                          onClick={() => void handlePasteImport()}
                          className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {pasting ? "Importando..." : "Confirmar Importação em Massa"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <form onSubmit={handleAddStudent} className="grid sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    value={enrollment}
                    onChange={(e) => setEnrollment(e.target.value)}
                    placeholder="Matrícula"
                    className="border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nome completo"
                    className="sm:col-span-2 border border-slate-300 rounded-lg px-3 py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      placeholder="PIN (opc.)"
                      className="flex-1 sm:w-24 min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center bg-slate-900 text-white px-3 rounded-lg hover:bg-slate-800"
                      title="Adicionar aluno"
                    >
                      <UserPlus className="w-4 h-4" />
                    </button>
                  </div>
                </form>
                {feedback ? <p className="text-xs text-emerald-700 font-medium">{feedback}</p> : null}
              </div>

              {/* Cards mobile (< md) */}
              <div className="md:hidden space-y-2.5">
                {students.map((s) => (
                  <div key={s.id} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
                    {editingStudentId === s.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editStEnrollment}
                          onChange={(e) => setEditStEnrollment(e.target.value)}
                          placeholder="Matrícula"
                          className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={editStName}
                          onChange={(e) => setEditStName(e.target.value)}
                          placeholder="Nome completo"
                          className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="text"
                          value={editStPin}
                          onChange={(e) => setEditStPin(e.target.value)}
                          placeholder="PIN Consulta"
                          className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveStudentEdit()}
                            className="flex-1 min-h-[44px] rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                          >
                            <Check className="w-4 h-4" /> Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingStudentId(null)}
                            className="flex-1 min-h-[44px] rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1"
                          >
                            <X className="w-4 h-4" /> Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">{s.fullName}</div>
                          <div className="text-xs font-mono text-slate-500">
                            Matrícula: {s.enrollmentCode} · PIN: {s.lookupPin || "—"}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStudentId(s.id);
                              setEditStEnrollment(s.enrollmentCode);
                              setEditStName(s.fullName);
                              setEditStPin(s.lookupPin || "");
                            }}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                            title="Editar aluno/PIN"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteStudent(s.id, s.fullName)}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600"
                            title="Remover/Arquivar aluno"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-2.5">Matrícula</th>
                      <th className="text-left px-4 py-2.5">Nome</th>
                      <th className="text-left px-4 py-2.5">PIN Consulta</th>
                      <th className="text-right px-4 py-2.5">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((s) => (
                      <tr key={s.id}>
                        {editingStudentId === s.id ? (
                          <>
                            <td className="px-4 py-2">
                              <input
                                type="text"
                                value={editStEnrollment}
                                onChange={(e) => setEditStEnrollment(e.target.value)}
                                className="w-28 border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="text"
                                value={editStName}
                                onChange={(e) => setEditStName(e.target.value)}
                                className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                              />
                            </td>
                            <td className="px-4 py-2">
                              <input
                                type="text"
                                value={editStPin}
                                onChange={(e) => setEditStPin(e.target.value)}
                                placeholder="PIN"
                                className="w-24 border border-slate-300 rounded px-2 py-1 text-xs font-mono"
                              />
                            </td>
                            <td className="px-4 py-2 text-right space-x-1">
                              <button
                                type="button"
                                onClick={() => void handleSaveStudentEdit()}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-emerald-600 text-white"
                                title="Salvar"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingStudentId(null)}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-slate-200 text-slate-700"
                                title="Cancelar"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-4 py-2.5 font-mono text-xs">{s.enrollmentCode}</td>
                            <td className="px-4 py-2.5 font-medium">{s.fullName}</td>
                            <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                              {s.lookupPin || "—"}
                            </td>
                            <td className="px-4 py-2.5 text-right space-x-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStudentId(s.id);
                                  setEditStEnrollment(s.enrollmentCode);
                                  setEditStName(s.fullName);
                                  setEditStPin(s.lookupPin || "");
                                }}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                                title="Editar aluno/PIN"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteStudent(s.id, s.fullName)}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                                title="Remover/Arquivar aluno"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Selecione ou crie uma turma à esquerda.
            </div>
          )}
        </div>
      </div>
    </TeacherShell>
  );
}
