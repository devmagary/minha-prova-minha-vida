"use client";

import React, { useEffect, useState } from "react";
import { Check, CheckCircle2, Lock, Search, ShieldAlert, X } from "lucide-react";
import type { ControlledStudentResult } from "@mpmv/core";

type PortalApiResponse =
  | ControlledStudentResult
  | { status: "not_found" }
  | { status: "not_graded_yet" }
  | { error: string };

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

function formatCorrectAnswer(val: unknown, type: "mc" | "tf" | "open", annulled?: boolean): string {
  if (annulled) return "Anulada";
  if (type === "open") return "Discursiva";
  if (type === "mc") {
    if (typeof val === "number") return LETTERS[val] ?? String(val + 1);
    return "—";
  }
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (item === true || item === "T" || item === 1) return "V";
        if (item === false || item === "F" || item === 0) return "F";
        return "—";
      })
      .join(" · ");
  }
  return "—";
}

function formatStudentAnswer(val: unknown, type: "mc" | "tf" | "open"): string {
  if (type === "open") return "Discursiva";
  if (type === "mc") {
    if (Array.isArray(val)) {
      if (val.length === 0) return "Em branco";
      const mapped = val.map((idx) =>
        typeof idx === "number" ? (LETTERS[idx] ?? String(idx + 1)) : String(idx),
      );
      return mapped.length === 1 ? mapped[0]! : `${mapped.join(", ")} (dupla)`;
    }
    if (typeof val === "number") return LETTERS[val] ?? String(val + 1);
    return "—";
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return "Em branco";
    return val
      .map((item) => {
        if (item === true || item === "T" || item === 1) return "V";
        if (item === false || item === "F" || item === 0) return "F";
        if (item === "multiple_marked") return "Dupla";
        if (item === "blank") return "—";
        return String(item);
      })
      .join(" · ");
  }
  return "—";
}

export default function StudentResultPortalPage() {
  const [examCode, setExamCode] = useState("");
  const [enrollmentOrPin, setEnrollmentOrPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PortalApiResponse | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const code = sp.get("code");
    if (code) setExamCode(code);
  }, []);

  async function handleConsult(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/public/result", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examCode, enrollmentOrPin }),
      });
      const data = (await res.json()) as PortalApiResponse;
      setResult(data);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl p-4 sm:p-7 space-y-5 sm:space-y-6">
        <div className="text-center space-y-1">
          <div className="text-xs font-bold uppercase tracking-widest text-indigo-600">
            Minha Prova Minha Vida
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Consulta de Resultado</h1>
          <p className="text-sm text-slate-500">
            Informe o código impresso na sua prova e sua matrícula (ou PIN) para consultar.
          </p>
        </div>

        <form onSubmit={handleConsult} className="grid sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={examCode}
            onChange={(e) => setExamCode(e.target.value)}
            placeholder="Código (ex: MP-A1B2C3.0)"
            className="border border-slate-300 rounded-lg px-3 py-2.5 text-sm font-mono"
          />
          <input
            type="text"
            value={enrollmentOrPin}
            onChange={(e) => setEnrollmentOrPin(e.target.value)}
            placeholder="Matrícula ou PIN"
            className="border border-slate-300 rounded-lg px-3 py-2.5 text-sm font-mono"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4 py-2.5 text-sm font-semibold"
          >
            <Search className="w-4 h-4" />
            {loading ? "Consultando..." : "Consultar"}
          </button>
        </form>

        {result && "error" in result ? (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {result.error}
          </div>
        ) : null}

        {result && "status" in result && result.status === "not_found" ? (
          <div className="p-4 rounded-xl bg-slate-100 text-slate-700 text-sm flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-slate-500" />
            Código de prova não localizado. Verifique se digitou exatamente como impresso.
          </div>
        ) : null}

        {result && "status" in result && result.status === "blocked" ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              {result.reason === "scheduled_future" && result.releaseAt
                ? `Resultado agendado para liberação em ${new Date(result.releaseAt).toLocaleString("pt-BR")}.`
                : "Os resultados desta avaliação ainda estão privados pelo professor."}
            </div>
          </div>
        ) : null}

        {result && "status" in result && result.status === "requires_credential" ? (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-sm">
            Informe sua Matrícula ou PIN no campo acima para liberar sua consulta individual.
          </div>
        ) : null}

        {result && "status" in result && result.status === "invalid_credential" ? (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            Matrícula ou PIN não conferem com o aluno vinculado a esta prova.
          </div>
        ) : null}

        {result && "status" in result && result.status === "not_graded_yet" ? (
          <div className="p-4 rounded-xl bg-slate-100 text-slate-700 text-sm">
            Esta prova ainda não foi corrigida. Tente novamente em instantes.
          </div>
        ) : null}

        {result && "status" in result && result.status === "ok" ? (
          <div className="border border-slate-200 rounded-xl p-5 space-y-4 bg-slate-50">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="text-xs font-mono text-slate-500">{result.variationCode}</div>
                <h2 className="font-bold text-slate-900">{result.examTitle}</h2>
                {"studentName" in result && result.studentName ? (
                  <p className="text-sm text-slate-700 mt-0.5">Aluno: {result.studentName}</p>
                ) : null}
              </div>
              {"finalScore" in result ? (
                <div className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-xl">
                  <CheckCircle2 className="w-5 h-5" />
                  <span className="text-lg font-bold">
                    {result.finalScore.toFixed(2)} / {result.maxScore.toFixed(2)}
                  </span>
                </div>
              ) : null}
            </div>

            {"answerKey" in result ? (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  {result.releaseLevel === "public_key" ? "Gabarito Oficial" : "Desempenho por Questão"}
                </h3>
                <div className="grid sm:grid-cols-2 gap-2">
                  {result.answerKey.map((item) => {
                    const hasStudentData = "studentAnswer" in item;
                    const studentText = hasStudentData
                      ? formatStudentAnswer(item.studentAnswer, item.type)
                      : "";
                    const isBlank =
                      hasStudentData &&
                      (studentText === "Em branco" || studentText === "—");
                    const isCorrect =
                      "isCorrect" in item && typeof item.isCorrect === "boolean"
                        ? item.isCorrect
                        : undefined;
                    const earned =
                      "earnedPoints" in item && typeof item.earnedPoints === "number"
                        ? item.earnedPoints
                        : undefined;
                    const rowTone = item.annulled
                      ? "bg-indigo-50/70 border-indigo-200"
                      : item.type === "open"
                        ? "bg-white border-slate-200"
                        : isCorrect === true
                          ? "bg-emerald-50/60 border-emerald-200"
                          : hasStudentData && isCorrect === false && !isBlank
                            ? "bg-rose-50/60 border-rose-200"
                            : "bg-white border-slate-200";

                    return (
                      <div
                        key={item.order}
                        className={`border rounded-lg px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${rowTone}`}
                      >
                        <div className="flex items-center gap-1.5">
                          {item.annulled ? (
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                              ✓
                            </span>
                          ) : item.type !== "open" && isCorrect === true ? (
                            <span
                              title="Acertou"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white"
                            >
                              <Check className="w-3 h-3" />
                            </span>
                          ) : item.type !== "open" && hasStudentData && isCorrect === false ? (
                            <span
                              title="Errou"
                              className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-600 text-white"
                            >
                              <X className="w-3 h-3" />
                            </span>
                          ) : null}
                          <span className="font-bold text-slate-900">Q.{item.order}</span>
                        </div>
                        <span className="text-slate-700">
                          Gabarito:{" "}
                          <strong className="text-slate-900">
                            {formatCorrectAnswer(item.correctAnswer, item.type, item.annulled)}
                          </strong>
                        </span>
                        {hasStudentData ? (
                          <span
                            className={`font-semibold ${
                              item.type === "open"
                                ? "text-slate-600"
                                : isCorrect === true
                                  ? "text-emerald-700"
                                  : isBlank
                                    ? "text-slate-500"
                                    : "text-rose-700"
                            }`}
                          >
                            Sua resp.: {studentText}
                          </span>
                        ) : null}
                        {earned !== undefined ? (
                          <span className="font-mono text-[11px] text-slate-600 ml-auto">
                            {earned.toFixed(2)}/{item.points.toFixed(2)} pts
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {"scanImageUrl" in result && result.scanImageUrl ? (
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                  Cartão-Resposta Corrigido
                </h3>
                <img
                  src={result.scanImageUrl}
                  alt="Espelho da correção"
                  className="w-full h-auto rounded-lg border border-slate-200"
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
