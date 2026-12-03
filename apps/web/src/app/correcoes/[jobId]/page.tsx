"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Download, Eye, ShieldCheck, Upload, X } from "lucide-react";
import type { ReleaseLevel } from "@mpmv/core";
import { TeacherShell } from "@/components/TeacherShell";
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
  const [message, setMessage] = useState("");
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
  }

  useEffect(() => {
    void loadDetails();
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

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/jobs/${params.jobId}/grade-upload`, {
        method: "POST",
        body: form,
      });
      const data = (await res.json()) as { error?: string; submission?: GradingSubmissionDTO };
      if (!res.ok) {
        setMessage(data.error || "Não foi possível ler o cartão-resposta. Tente tirar uma foto mais nítida.");
        return;
      }
      setMessage(
        `Cartão ${data.submission?.variationCode} corrigido: ${data.submission?.objectiveScore.toFixed(2)} pts objetivos.`,
      );
      await loadDetails();
    } finally {
      setUploading(false);
      e.target.value = "";
    }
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

  return (
    <TeacherShell
      title={`${job.publicJobCode} — ${job.title}`}
      subtitle={`${variations.length} ${variations.length === 1 ? "modelo emitido" : "modelos emitidos"} · ${submissions.length} ${submissions.length === 1 ? "corrigida" : "corrigidas"}`}
      actions={
        <>
          <a
            href={`/api/jobs/${job.id}/export?format=csv`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-100"
          >
            <Download className="w-4 h-4" />
            Planilha CSV
          </a>
          <a
            href={`/api/jobs/${job.id}/export?format=xlsx`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            Planilha Excel
          </a>
        </>
      }
    >
      <div className="grid lg:grid-cols-2 gap-5 mb-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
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
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm bg-white"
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
                className="w-full border border-slate-300 rounded-lg px-2.5 py-2 text-sm"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveRelease()}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Salvar Política de Liberação
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-800 mb-1">Enviar Foto do Cartão-Resposta</h3>
            <p className="text-xs text-slate-500">
              Lê automaticamente o código da folha e corrige as marcações do cartão-resposta.
            </p>
          </div>
          <div className="mt-4">
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer">
              <Upload className="w-4 h-4" />
              {uploading ? "Corrigindo cartão-resposta..." : "Enviar Foto do Cartão-Resposta"}
              <input
                type="file"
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
        <div className="mb-4 p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-medium">
          {message}
        </div>
      ) : null}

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

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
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
            {submissions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                  Nenhuma folha corrigida ainda. Envie uma foto acima ou use o aplicativo no celular.
                </td>
              </tr>
            ) : (
              submissions.map((sub) => (
                <tr key={sub.id}>
                  <td className="px-4 py-3 font-mono text-xs font-bold">{sub.variationCode}</td>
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs font-medium"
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
              <button type="button" onClick={() => setAuditImage(null)} className="p-1 rounded hover:bg-slate-100">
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
