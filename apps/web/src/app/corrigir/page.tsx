"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  CloudOff,
  Flashlight,
  FolderUp,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import {
  clearJobPacksCache,
  getSessionMeta,
  listJobPacks,
  listPendingSubmissions,
  enqueueOfflineSubmission,
  removePendingSubmission,
  type OfflineJobPack,
  type OfflinePendingSubmission,
} from "@/lib/offlineDb";
import {
  detectQrAndFiducialsLocal,
  fileOrBlobToBytes,
  gradeImageLocal,
  prefetchOfflineSessionAndJobs,
  syncPendingQueue,
  warmupOmrWorker,
  type OmrWasmGradeResult,
} from "@/lib/omrWasmClient";

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Sem suporte de audio
  }
}

async function resizeImageFileForWasm(file: File): Promise<Uint8Array> {
  if (file.size <= 1_400_000) {
    return fileOrBlobToBytes(file);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
      el.src = url;
    });
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return fileOrBlobToBytes(file);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9),
    );
    if (!blob) return fileOrBlobToBytes(file);
    return fileOrBlobToBytes(blob);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function CorrigirMobilePage() {
  const [tab, setTab] = useState<"camera" | "queue">("camera");
  const [isOnline, setIsOnline] = useState(true);
  const [hasOfflineKey, setHasOfflineKey] = useState(false);
  const [packs, setPacks] = useState<OfflineJobPack[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [pendingQueue, setPendingQueue] = useState<OfflinePendingSubmission[]>([]);
  const [preparingOffline, setPreparingOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [guideStatus, setGuideStatus] = useState("Aponte para o QR Code e os 4 quadrados pretos");
  const [stabilityHits, setStabilityHits] = useState(0);
  const [processing, setProcessing] = useState(false);

  const [gradedResult, setGradedResult] = useState<{
    omr: OmrWasmGradeResult;
    matchedJobId: string;
    matchedJobCode: string;
    maxScore: number;
    hasDiscursive: boolean;
    elapsedMs: number;
  } | null>(null);
  const [studentId, setStudentId] = useState("");
  const [discursiveInput, setDiscursiveInput] = useState("0");
  const [banner, setBanner] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectBusyRef = useRef(false);
  const stabilityRef = useRef(0);

  const selectedPack = useMemo(
    () => packs.find((p) => p.jobId === selectedJobId) || packs[0] || null,
    [packs, selectedJobId],
  );

  const refreshLocalState = useCallback(async () => {
    const [meta, cachedPacks, queue] = await Promise.all([
      getSessionMeta(),
      listJobPacks(),
      listPendingSubmissions(),
    ]);
    setHasOfflineKey(Boolean(meta?.qrVerificationKey));
    setPacks(cachedPacks);
    setPendingQueue(queue);
    setSelectedJobId((prev) =>
      cachedPacks.some((p) => p.jobId === prev) ? prev : cachedPacks[0]?.jobId || "",
    );
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
    stabilityRef.current = 0;
    setStabilityHits(0);
  }, []);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    void warmupOmrWorker().catch(() => undefined);
    void refreshLocalState().then(async () => {
      if (typeof navigator !== "undefined" && navigator.onLine) {
        try {
          await prefetchOfflineSessionAndJobs(12);
          await refreshLocalState();
        } catch {
          // Segue com cache local existente
        }
      }
    });

    const onOnline = () => {
      setIsOnline(true);
      void syncPendingQueue().then(() => refreshLocalState());
    };
    const onOffline = () => setIsOnline(false);
    const onQueueChanged = () => {
      void refreshLocalState();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("mpmv:queue-changed", onQueueChanged);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("mpmv:queue-changed", onQueueChanged);
      stopCamera();
    };
  }, [refreshLocalState, stopCamera]);

  async function handlePrepareOffline() {
    if (!navigator.onLine) {
      setBanner({ tone: "warn", text: "Você está sem internet. Conecte 1 vez para baixar provas novas." });
      return;
    }
    setPreparingOffline(true);
    setBanner(null);
    try {
      const result = await prefetchOfflineSessionAndJobs(15);
      await refreshLocalState();
      setBanner({
        tone: "ok",
        text:
          result.removedJobs > 0
            ? `Cache atualizado: ${result.cachedJobs} ${result.cachedJobs === 1 ? "lote salvo" : "lotes salvos"} e ${result.removedJobs} ${result.removedJobs === 1 ? "lote excluído removido" : "lotes excluídos removidos"} do aparelho.`
            : `Cache offline atualizado com ${result.cachedJobs} ${result.cachedJobs === 1 ? "lote salvo" : "lotes salvos"}.`,
      });
    } catch {
      setBanner({ tone: "err", text: "Não foi possível preparar os pacotes offline agora." });
    } finally {
      setPreparingOffline(false);
    }
  }

  async function handleClearCache() {
    const removed = await clearJobPacksCache();
    await refreshLocalState();
    setBanner({
      tone: "ok",
      text:
        removed > 0
          ? `${removed} ${removed === 1 ? "lote removido" : "lotes removidos"} do cache do aparelho. Sua fila pendente foi preservada.`
          : "Nenhum lote salvo no cache para limpar.",
    });
  }

  const processCapturedBytes = useCallback(
    async (bytes: Uint8Array) => {
      setProcessing(true);
      setBanner(null);
      try {
        const meta = await getSessionMeta();
        const t0 = performance.now();
        const packForMode = selectedPack;
        const omr = await gradeImageLocal(bytes, {
          qrHmacSecret: meta?.qrVerificationKey || null,
          tfScoringMode: packForMode?.tfScoringMode || "proportional",
        });
        const elapsedMs = Math.round(performance.now() - t0);

        if (!omr.success || !omr.variationCode) {
          setBanner({
            tone: "err",
            text: omr.warnings[0] || "Não foi possível ler o cartão-resposta. Enquadre novamente.",
          });
          return;
        }

        // Casa o lote pelo jobCode do QR ou pela variacao em cache
        const matchedPack =
          packs.find((p) => omr.jobCode && p.publicJobCode.toLowerCase() === omr.jobCode.toLowerCase()) ||
          packs.find((p) =>
            p.variations.some((v) => v.variationCode.toLowerCase() === omr.variationCode!.toLowerCase()),
          ) ||
          selectedPack;

        if (!matchedPack) {
          setBanner({
            tone: "warn",
            text: `Cartão ${omr.variationCode} lido (${omr.objectiveScore.toFixed(2)} pts), mas este lote ainda não está em cache. Toque em "Preparar Offline" conectado.`,
          });
          return;
        }

        const matchedVar = matchedPack.variations.find(
          (v) => v.variationCode.toLowerCase() === omr.variationCode!.toLowerCase(),
        );

        stopCamera();
        playBeep();
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(70);
        }

        const maxScore = matchedVar?.maxScore || omr.maxObjectiveScore || 10;
        const hasDiscursive = matchedVar?.hasDiscursive ?? maxScore > omr.maxObjectiveScore;
        setSelectedJobId(matchedPack.jobId);
        setStudentId(matchedVar?.studentId || omr.student?.id || "");
        setDiscursiveInput("0");
        setGradedResult({
          omr,
          matchedJobId: matchedPack.jobId,
          matchedJobCode: matchedPack.publicJobCode,
          maxScore,
          hasDiscursive,
          elapsedMs,
        });
      } catch (err) {
        setBanner({
          tone: "err",
          text: err instanceof Error ? err.message : "Erro ao processar o cartão localmente.",
        });
      } finally {
        setProcessing(false);
      }
    },
    [packs, selectedPack, stopCamera],
  );

  async function startCamera() {
    setBanner(null);
    setGradedResult(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1600 },
          height: { ideal: 1200 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean } | undefined;
      setTorchSupported(Boolean(caps?.torch));
    } catch {
      setBanner({
        tone: "err",
        text: "Não foi possível abrir a câmera. Verifique a permissão ou use 'Escolher Foto'.",
      });
    }
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  const captureFrameBlob = useCallback(async (maxWidth: number, quality: number): Promise<Uint8Array | null> => {
    const video = videoRef.current;
    if (!video || video.videoWidth < 60 || video.videoHeight < 60) return null;
    const scale = Math.min(1, maxWidth / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality),
    );
    if (!blob) return null;
    return fileOrBlobToBytes(blob);
  }, []);

  const handleManualCapture = useCallback(async () => {
    if (processing) return;
    const bytes = await captureFrameBlob(1800, 0.92);
    if (!bytes) {
      setBanner({ tone: "warn", text: "Aguarde a imagem da câmera carregar." });
      return;
    }
    await processCapturedBytes(bytes);
  }, [captureFrameBlob, processCapturedBytes, processing]);

  // Loop de pre-deteccao para auto-captura assistida quando QR + 4 fiduciais estabilizarem
  useEffect(() => {
    if (!cameraActive || !autoCapture || gradedResult) return;

    const timer = window.setInterval(async () => {
      if (detectBusyRef.current || processing) return;
      detectBusyRef.current = true;
      try {
        const previewBytes = await captureFrameBlob(1080, 0.78);
        if (!previewBytes) return;
        const meta = await getSessionMeta();
        const quick = await detectQrAndFiducialsLocal(previewBytes, meta?.qrVerificationKey || null);
        if (quick.readyToCapture) {
          const hits = stabilityRef.current + 1;
          stabilityRef.current = hits;
          setStabilityHits(hits);
          if (hits >= 2) {
            setGuideStatus("Cartão alinhado! Corrigindo...");
            const fullBytes = await captureFrameBlob(1800, 0.92);
            if (fullBytes) {
              await processCapturedBytes(fullBytes);
            }
          } else {
            setGuideStatus(`QR ${quick.variationCode || ""} detectado! Segure firme...`);
          }
        } else if (quick.qrFound) {
          stabilityRef.current = 0;
          setStabilityHits(0);
          setGuideStatus(
            quick.qrValid
              ? "QR lido! Afaste um pouco para mostrar os 4 quadrados pretos."
              : "QR com assinatura de outra conta/chave.",
          );
        } else {
          stabilityRef.current = 0;
          setStabilityHits(0);
          setGuideStatus("Enquadre o QR Code e os 4 quadrados pretos");
        }
      } catch {
        // Ignora erro pontual de frame
      } finally {
        detectBusyRef.current = false;
      }
    }, 520);

    return () => window.clearInterval(timer);
  }, [autoCapture, cameraActive, captureFrameBlob, gradedResult, processCapturedBytes, processing]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProcessing(true);
    try {
      const bytes = await resizeImageFileForWasm(file);
      await processCapturedBytes(bytes);
    } finally {
      setProcessing(false);
    }
  }

  async function handleSaveSubmission() {
    if (!gradedResult) return;
    const pack = packs.find((p) => p.jobId === gradedResult.matchedJobId) || selectedPack;
    const maxDisc = Math.max(
      0,
      Number((gradedResult.maxScore - gradedResult.omr.objectiveScore).toFixed(2)),
    );
    const parsedDisc = Number(discursiveInput.replace(",", ".")) || 0;
    const clampedDisc = Math.max(0, Math.min(parsedDisc, maxDisc));
    const chosenStudent = pack?.students.find((s) => s.id === studentId) || null;

    const item: OfflinePendingSubmission = {
      clientSubmissionId: `off-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      jobId: gradedResult.matchedJobId,
      publicJobCode: gradedResult.matchedJobCode,
      variationCode: gradedResult.omr.variationCode || "",
      qrRaw: gradedResult.omr.qrRaw,
      studentId: chosenStudent?.id || (studentId || null),
      studentName: chosenStudent?.fullName || gradedResult.omr.student?.name || null,
      enrollmentCode: chosenStudent?.enrollmentCode || gradedResult.omr.student?.code || null,
      detectedAnswers: gradedResult.omr.questions,
      objectiveScore: gradedResult.omr.objectiveScore,
      maxObjectiveScore: gradedResult.omr.maxObjectiveScore,
      discursiveScore: clampedDisc,
      needsReview: gradedResult.omr.needsReview,
      annotatedImageBase64: gradedResult.omr.annotatedImageBase64,
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    await enqueueOfflineSubmission(item);
    setGradedResult(null);

    if (navigator.onLine) {
      const syncRes = await syncPendingQueue();
      await refreshLocalState();
      if (syncRes.failed === 0) {
        setBanner({
          tone: "ok",
          text: `Correção de ${item.variationCode} salva e enviada!`,
        });
        return;
      }
    } else {
      await refreshLocalState();
    }

    setBanner({
      tone: "warn",
      text: `Correção de ${item.variationCode} salva na fila offline! Será enviada automaticamente quando voltar a internet.`,
    });
  }

  async function handleManualSync() {
    if (!navigator.onLine) {
      setBanner({ tone: "warn", text: "Sem internet no momento. Os envios continuam salvos no aparelho." });
      return;
    }
    setSyncing(true);
    try {
      const { sent, failed, skippedPermanent } = await syncPendingQueue();
      await refreshLocalState();
      setBanner({
        tone: failed === 0 && skippedPermanent === 0 ? "ok" : "warn",
        text:
          failed === 0 && skippedPermanent === 0
            ? `${sent} ${sent === 1 ? "correção enviada" : "correções enviadas"} com sucesso!`
            : skippedPermanent > 0 && failed === 0
              ? `${sent} enviadas. ${skippedPermanent} ${skippedPermanent === 1 ? "item pertence a um lote excluído" : "itens pertencem a lotes excluídos"} — descarte na fila.`
              : `${sent} enviadas, ${failed} aguardando ajuste/conexão.`,
      });
    } finally {
      setSyncing(false);
    }
  }

  const syncableCount = useMemo(
    () => pendingQueue.filter((item) => !item.permanentError).length,
    [pendingQueue],
  );

  const maxDiscursiveAllowed = gradedResult
    ? Math.max(0, Number((gradedResult.maxScore - gradedResult.omr.objectiveScore).toFixed(2)))
    : 0;

  return (
    <TeacherShell
      title="Corrigir Provas"
      subtitle="Correção rápida pelo celular ou computador — funciona até sem internet."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePrepareOffline()}
            disabled={preparingOffline || !isOnline}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${preparingOffline ? "animate-spin" : ""}`} />
            <span>{preparingOffline ? "Atualizando..." : "Atualizar Offline"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleClearCache()}
            disabled={packs.length === 0}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span>Limpar cache</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4 max-w-2xl mx-auto">
        {/* Status de conectividade e seletor de lote */}
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                isOnline
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : hasOfflineKey
                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                    : "bg-red-50 text-red-700 border border-red-200"
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline
                ? hasOfflineKey
                  ? "Online · Modo Offline Pronto"
                  : "Online"
                : hasOfflineKey
                  ? "Modo Offline Ativo"
                  : "Offline (conecte 1x para baixar chave)"}
            </span>
            <span className="text-xs text-slate-500">
              {packs.length} {packs.length === 1 ? "lote salvo" : "lotes salvos"} no aparelho
            </span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Prova / Turma alvo (detecta automático pelo QR se disponível)
            </label>
            <select
              value={selectedPack?.jobId || ""}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {packs.length === 0 ? (
                <option value="">Nenhum lote salvo — gere uma prova ou toque em Preparar Offline</option>
              ) : (
                packs.map((p) => (
                  <option key={p.jobId} value={p.jobId}>
                    {p.publicJobCode} — {p.title}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Abas Camera / Fila */}
        <div className="grid grid-cols-2 gap-2 bg-slate-200/70 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setTab("camera")}
            className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
              tab === "camera" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-700"
            }`}
          >
            <Camera className="w-4 h-4" />
            Corrigir Agora
          </button>
          <button
            type="button"
            onClick={() => setTab("queue")}
            className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors flex items-center justify-center gap-2 ${
              tab === "queue" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-700"
            }`}
          >
            <CloudOff className="w-4 h-4" />
            Fila ({pendingQueue.length})
          </button>
        </div>

        {banner ? (
          <div
            className={`p-3 rounded-xl border text-xs font-medium ${
              banner.tone === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : banner.tone === "warn"
                  ? "bg-amber-50 border-amber-200 text-amber-900"
                  : "bg-red-50 border-red-200 text-red-800"
            }`}
          >
            {banner.text}
          </div>
        ) : null}

        {tab === "camera" ? (
          <div className="space-y-4">
            {!gradedResult ? (
              <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
                {cameraActive ? (
                  <div className="space-y-3">
                    <div className="relative rounded-xl overflow-hidden bg-slate-950">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="w-full aspect-[4/3] max-h-[44vh] object-cover"
                      />
                      {/* Moldura guia dos 4 fiduciais */}
                      <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-white/50 rounded-lg">
                        <span className="absolute -top-1 -left-1 w-4 h-4 border-t-4 border-l-4 border-indigo-400" />
                        <span className="absolute -top-1 -right-1 w-4 h-4 border-t-4 border-r-4 border-indigo-400" />
                        <span className="absolute -bottom-1 -left-1 w-4 h-4 border-b-4 border-l-4 border-indigo-400" />
                        <span className="absolute -bottom-1 -right-1 w-4 h-4 border-b-4 border-r-4 border-indigo-400" />
                      </div>
                      <div
                        className={`absolute bottom-2 inset-x-2 px-3 py-1.5 rounded-lg text-center text-xs font-semibold ${
                          stabilityHits > 0
                            ? "bg-emerald-600/90 text-white"
                            : "bg-slate-900/80 text-slate-100"
                        }`}
                      >
                        {guideStatus}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleManualCapture()}
                        disabled={processing}
                        className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <Camera className="w-5 h-5" />
                        {processing ? "Corrigindo..." : "Capturar Agora"}
                      </button>

                      {torchSupported ? (
                        <button
                          type="button"
                          onClick={() => void toggleTorch()}
                          className={`min-h-[48px] min-w-[48px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                            torchOn
                              ? "bg-amber-100 border-amber-400 text-amber-900"
                              : "bg-white border-slate-300 text-slate-700"
                          }`}
                          aria-label="Alternar lanterna"
                        >
                          <Flashlight className="w-4 h-4" />
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => setAutoCapture((v) => !v)}
                        className={`min-h-[48px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${
                          autoCapture
                            ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                            : "bg-slate-100 border-slate-300 text-slate-600"
                        }`}
                      >
                        <Zap className="w-4 h-4" />
                        {autoCapture ? "Auto" : "Manual"}
                      </button>

                      <button
                        type="button"
                        onClick={stopCamera}
                        className="min-h-[48px] px-3 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
                      >
                        Fechar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      disabled={processing}
                      className="min-h-[56px] px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-2.5"
                    >
                      <Camera className="w-5 h-5" />
                      Abrir Câmera (Auto)
                    </button>

                    <label className="min-h-[56px] px-4 py-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2.5 cursor-pointer">
                      <FolderUp className="w-5 h-5 text-indigo-600" />
                      {processing ? "Corrigindo foto..." : "Escolher Foto / Galeria"}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileSelect}
                        disabled={processing}
                        className="hidden"
                      />
                    </label>
                  </div>
                )}

                <p className="text-[11px] text-slate-500 text-center">
                  A leitura da folha acontece direto no seu aparelho, sem gastar internet.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                      Folha Corrigida
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">
                      {gradedResult.omr.variationCode}
                    </h3>
                  </div>
                  <div className="flex flex-col items-end">
                    <div className="text-xs font-medium text-slate-500">Nota Objetiva</div>
                    <div className="text-2xl font-extrabold text-emerald-700 font-mono leading-tight">
                      {gradedResult.omr.objectiveScore.toFixed(2)} /{" "}
                      {gradedResult.omr.maxObjectiveScore.toFixed(2)}
                    </div>
                  </div>
                </div>

                {gradedResult.omr.needsReview ? (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                    Atenção: há questão em branco ou marcada duas vezes nesta folha. Confira o recorte abaixo.
                  </div>
                ) : null}

                {gradedResult.omr.annotatedImageBase64 ? (
                  <img
                    src={`data:image/jpeg;base64,${gradedResult.omr.annotatedImageBase64}`}
                    alt="Recorte OMR conferido"
                    className="w-full h-auto rounded-lg border border-slate-200"
                  />
                ) : null}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Aluno(a)
                    </label>
                    <select
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value)}
                      className="w-full min-h-[44px] border border-slate-300 rounded-lg px-2.5 py-2 text-sm bg-white"
                    >
                      <option value="">Sem vínculo (Avulsa)</option>
                      {(packs.find((p) => p.jobId === gradedResult.matchedJobId)?.students || []).map(
                        (st) => (
                          <option key={st.id} value={st.id}>
                            {st.enrollmentCode} — {st.fullName}
                          </option>
                        ),
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Nota Discursiva (máx. {maxDiscursiveAllowed.toFixed(2)})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={discursiveInput}
                      onChange={(e) => setDiscursiveInput(e.target.value)}
                      className="w-full min-h-[44px] border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleSaveSubmission()}
                    className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    Salvar e Próxima
                  </button>
                  <button
                    type="button"
                    onClick={() => setGradedResult(null)}
                    className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold"
                  >
                    Descartar
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Provas aguardando envio ({pendingQueue.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Sincronizam automaticamente quando houver conexão.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={syncing || syncableCount === 0 || !isOnline}
                className="min-h-[44px] px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                {syncing ? "Sincronizando..." : "Sincronizar Agora"}
              </button>
            </div>

            {pendingQueue.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Nenhuma folha aguardando envio. Tudo sincronizado!
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendingQueue.map((item) => {
                  const isDeletedJob = item.permanentError || item.errorReason === "job_deleted";
                  return (
                    <div
                      key={item.clientSubmissionId}
                      className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-3 ${
                        isDeletedJob
                          ? "border-red-200 bg-red-50/50"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900 truncate">
                            {item.variationCode} ({item.publicJobCode})
                          </span>
                          {isDeletedJob ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                              Lote excluído no servidor
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-600">
                          Obj: {item.objectiveScore.toFixed(2)} · Disc: {item.discursiveScore.toFixed(2)}
                        </div>
                        {item.status === "error" && item.errorMessage ? (
                          <div className="text-[11px] text-red-700 mt-0.5">{item.errorMessage}</div>
                        ) : (
                          <div className="text-[11px] text-amber-700 mt-0.5">Aguardando envio</div>
                        )}
                      </div>
                      {isDeletedJob ? (
                        <button
                          type="button"
                          onClick={() => void removePendingSubmission(item.clientSubmissionId).then(refreshLocalState)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                        >
                          <Trash2 className="w-4 h-4" />
                          Descartar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void removePendingSubmission(item.clientSubmissionId).then(refreshLocalState)}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600"
                          aria-label="Remover item da fila"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </TeacherShell>
  );
}
