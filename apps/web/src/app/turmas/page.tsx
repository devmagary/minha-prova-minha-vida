"use client";

import React, { useEffect, useState } from "react";
import { Plus, Upload, UserPlus, Users } from "lucide-react";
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
      subtitle="Cadastre turmas e importe listas CSV/XLSX para gerar provas nominais ou vincular avulsas."
    >
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="space-y-4">
          <form
            onSubmit={handleCreateClass}
            className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
          >
            <h3 className="text-sm font-bold text-slate-800">Nova Turma</h3>
            <input
              type="text"
              required
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="Ex: 2º Ano B — Manhã"
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={newClassPeriod}
                onChange={(e) => setNewClassPeriod(e.target.value)}
                placeholder="Período (2026.1)"
                className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 rounded-lg text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                Criar
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
            {classes.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedClassId(c.id)}
                className={`w-full text-left px-4 py-3 flex items-center justify-between transition-colors ${
                  selectedClassId === c.id ? "bg-indigo-50 border-l-4 border-indigo-600" : "hover:bg-slate-50"
                }`}
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500">{c.period || "Sem período"}</div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded bg-slate-100 text-slate-700">
                  <Users className="w-3.5 h-3.5" />
                  {c.studentCount}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {selectedClassId ? (
            <>
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-slate-800">Adicionar Aluno ou Importar Planilha</h3>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Importar CSV / XLSX
                    <input
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      onChange={handleBulkImport}
                      className="hidden"
                    />
                  </label>
                </div>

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
                      className="w-24 border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center bg-slate-900 text-white px-3 rounded-lg hover:bg-slate-800"
                      title="Adicionar aluno"
                    >
                      <UserPlus className="w-4 h-4" />
                    </button>
                  </div>
                </form>
                {feedback ? <p className="text-xs text-emerald-700 font-medium">{feedback}</p> : null}
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-2.5">Matrícula</th>
                      <th className="text-left px-4 py-2.5">Nome</th>
                      <th className="text-left px-4 py-2.5">PIN Consulta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-mono text-xs">{s.enrollmentCode}</td>
                        <td className="px-4 py-2.5 font-medium">{s.fullName}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                          {s.lookupPin || "—"}
                        </td>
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
