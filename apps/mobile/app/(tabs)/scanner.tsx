import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
  type CameraViewProps,
} from "expo-camera";
import NetInfo from "@react-native-community/netinfo";
import type { QrExamPayload } from "@mpmv/core";
import {
  ApiClientError,
  fetchJobStudents,
  fetchJobs,
  patchSubmissionManual,
  toFriendlyNetworkError,
  uploadOmrPhoto,
  type MobileJobItem,
  type MobileStudentItem,
} from "@/lib/api";
import { compressOmrPhoto } from "@/lib/imageCompression";
import { enqueueOfflineScan } from "@/lib/offlineQueue";
import { evaluateScannedQr } from "@/lib/scannerQr";
import { loadAppSettings } from "@/lib/settings";

const TypedCameraView = CameraView as unknown as React.ComponentType<
  CameraViewProps & { ref?: React.Ref<CameraView> }
>;

export default function ScannerScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [qrSecret, setQrSecret] = useState("");
  const [qrRaw, setQrRaw] = useState<string | null>(null);
  const [qrPayload, setQrPayload] = useState<QrExamPayload | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [torchOn, setTorchOn] = useState(false);

  const [busy, setBusy] = useState(false);
  const [busyMessage, setBusyMessage] = useState("");
  const [lastCompressedKb, setLastCompressedKb] = useState<number | null>(null);
  const [annotatedCropUri, setAnnotatedCropUri] = useState<string | null>(null);

  const [jobs, setJobs] = useState<MobileJobItem[]>([]);
  const [selectedJobCode, setSelectedJobCode] = useState("");
  const [students, setStudents] = useState<MobileStudentItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [discursiveText, setDiscursiveText] = useState("0");
  const [lastSubmissionId, setLastSubmissionId] = useState<string | null>(null);
  const [lastResultSummary, setLastResultSummary] = useState<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);

  const loadInitialData = useCallback(async () => {
    const s = await loadAppSettings();
    setQrSecret(s.qrHmacSecret);
    if (s.authToken) {
      try {
        const list = await fetchJobs();
        setJobs(list);
        if (list.length > 0 && !selectedJobCode) {
          setSelectedJobCode(list[0]!.publicJobCode);
        }
      } catch {
        // modo offline ou servidor indisponivel
      }
    }
  }, [selectedJobCode]);

  useEffect(() => {
    void loadInitialData();
    const unsub = NetInfo.addEventListener((state) => {
      const webOffline = Platform.OS === "web" && typeof navigator !== "undefined" && !navigator.onLine;
      setIsOnline(state.isConnected !== false && !webOffline);
    });
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const syncWebNet = () => setIsOnline(typeof navigator === "undefined" ? true : navigator.onLine);
      syncWebNet();
      window.addEventListener("online", syncWebNet);
      window.addEventListener("offline", syncWebNet);
      return () => {
        unsub();
        window.removeEventListener("online", syncWebNet);
        window.removeEventListener("offline", syncWebNet);
      };
    }
    return () => unsub();
  }, [loadInitialData]);

  useEffect(() => {
    const code = selectedJobCode.trim();
    if (!code || !isOnline) return;
    void fetchJobStudents(code)
      .then(setStudents)
      .catch(() => {});
  }, [selectedJobCode, isOnline]);

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    const outcome = evaluateScannedQr(result.data, qrRaw, qrSecret);
    if (outcome.status === "ignored") return;
    setQrRaw(outcome.raw);
    setQrError(null);

    if (outcome.status === "invalid") {
      setQrPayload(null);
      setQrError("Código da folha não reconhecido. Tente enquadrar novamente.");
      return;
    }

    setQrPayload(outcome.payload);
    setSelectedJobCode(outcome.payload.jc);
    setSelectedStudentId(outcome.payload.st?.id ?? null);
    setLastResultSummary(null);
    setLastSubmissionId(null);
    setAnnotatedCropUri(null);

    if (isOnline && !outcome.payload.st) {
      void fetchJobStudents(outcome.payload.jc)
        .then(setStudents)
        .catch(() => setStudents([]));
    }
  }

  async function processPhotoUri(rawUri: string, explicitJobCode?: string) {
    const effectiveJobCode = (explicitJobCode || qrPayload?.jc || selectedJobCode).trim();
    if (!effectiveJobCode) {
      setLastResultSummary("Escolha uma prova acima ou aponte a câmera para o código da folha.");
      return;
    }

    setBusy(true);
    setBusyMessage("Preparando foto...");
    setAnnotatedCropUri(null);
    try {
      const compressed = await compressOmrPhoto(rawUri);
      setLastCompressedKb(compressed.sizeKb);
      const discScore = Number(discursiveText.replace(",", ".")) || 0;
      const offlineNow =
        !isOnline ||
        (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.onLine === false);

      if (offlineNow) {
        await enqueueOfflineScan({
          photoUri: compressed.uri,
          qrRaw: qrRaw || "",
          variationCode: qrPayload?.vc || effectiveJobCode,
          jobCode: effectiveJobCode,
          studentId: selectedStudentId,
          discursiveScore: discScore,
        });
        setLastResultSummary(
          "Foto salva na Fila de Envio. Será corrigida assim que a internet voltar.",
        );
        return;
      }

      setBusyMessage("Corrigindo cartão-resposta...");
      try {
        const res = await uploadOmrPhoto({
          jobCode: effectiveJobCode,
          photoUri: compressed.uri,
          fileBlob: compressed.blob,
          fileBase64: compressed.base64,
          studentId: selectedStudentId,
          discursiveScore: discScore,
        });
        setLastSubmissionId(res.submission.id);
        const cropB64 = res.omr.annotatedImageBase64
          ? `data:image/jpeg;base64,${res.omr.annotatedImageBase64}`
          : res.submission.scanImageBase64 || null;
        setAnnotatedCropUri(cropB64);
        setLastResultSummary(
          `Corrigida (${res.submission.variationCode}) · Objetivas: ${res.submission.objectiveScore.toFixed(2)} · Discursiva: ${res.submission.discursiveScore.toFixed(2)} · Total:\u00A0${res.submission.finalScore.toFixed(2)}/${res.submission.maxScore.toFixed(2)}`,
        );
        if (students.length === 0) {
          void fetchJobStudents(effectiveJobCode).then(setStudents).catch(() => {});
        }
      } catch (err) {
        if (err instanceof ApiClientError && err.status >= 400 && err.status < 500 && err.status !== 429) {
          setLastResultSummary(err.message);
        } else {
          await enqueueOfflineScan({
            photoUri: compressed.uri,
            qrRaw: qrRaw || "",
            variationCode: qrPayload?.vc || effectiveJobCode,
            jobCode: effectiveJobCode,
            studentId: selectedStudentId,
            discursiveScore: discScore,
          });
          setLastResultSummary(
            `${toFriendlyNetworkError(err)} Foto salva na Fila de Envio.`,
          );
        }
      }
    } finally {
      setBusy(false);
      setBusyMessage("");
    }
  }

  async function handleCaptureAndGrade() {
    if (!cameraRef.current || !qrPayload) return;
    setBusy(true);
    setBusyMessage("Capturando foto da folha...");
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: 0.9 });
      if (!pic?.uri) {
        setLastResultSummary("Não foi possível tirar a foto. Tente novamente.");
        return;
      }
      await processPhotoUri(pic.uri, qrPayload.jc);
    } finally {
      setBusy(false);
      setBusyMessage("");
    }
  }

  async function handlePickFromGallery() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    await processPhotoUri(result.assets[0].uri);
  }

  async function handleSaveManualPatch() {
    const discScore = Number(discursiveText.replace(",", ".")) || 0;
    if (lastSubmissionId) {
      await patchSubmissionManual(lastSubmissionId, {
        studentId: selectedStudentId,
        discursiveScore: discScore,
      });
      setLastResultSummary(`Nota discursiva (${discScore.toFixed(2)}) e aluno salvos.`);
    }
    setManualModalOpen(false);
  }

  const isWeb = Platform.OS === "web";
  const cameraDenied = !isWeb && permission && !permission.granted;

  return (
    <View style={styles.root}>
      {!isWeb && permission?.granted ? (
        <View style={styles.cameraContainer}>
          <TypedCameraView
            ref={cameraRef}
            style={styles.camera}
            facing="back"
            enableTorch={torchOn}
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={handleBarcodeScanned}
          >
            <View style={styles.topStatusBar}>
              <View style={[styles.badge, isOnline ? styles.badgeOnline : styles.badgeOffline]}>
                <Text style={styles.badgeText}>
                  {isOnline ? "Conectado" : "Sem internet (salvo no celular)"}
                </Text>
              </View>
              {qrPayload ? (
                <View style={styles.badgeQrOk}>
                  <Text style={styles.badgeText}>Folha identificada · {qrPayload.vc}</Text>
                </View>
              ) : (
                <View style={styles.badgeIdle}>
                  <Text style={styles.badgeText}>
                    {qrError || "Aponte para o código QR da folha"}
                  </Text>
                </View>
              )}
              <Pressable
                onPress={() => setTorchOn((v) => !v)}
                style={[styles.torchBtn, torchOn && styles.torchBtnOn]}
                accessibilityLabel="Alternar lanterna"
              >
                <Ionicons
                  name={torchOn ? "flash" : "flash-off"}
                  size={16}
                  color="#ffffff"
                />
              </Pressable>
            </View>

            {/* Moldura visual dos 4 quadrados dos cantos */}
            <View style={styles.guideFrame}>
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />
              <Text style={styles.guideHint}>
                Enquadre os 4 quadrados pretos dos cantos da folha
              </Text>
            </View>
          </TypedCameraView>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.webFallbackBox}>
          <View style={styles.topRowCompact}>
            <View style={[styles.badge, isOnline ? styles.badgeOnline : styles.badgeOffline]}>
              <Text style={styles.badgeText}>{isOnline ? "Conectado" : "Sem internet"}</Text>
            </View>
            {lastCompressedKb !== null ? (
              <View style={styles.badgeIdle}>
                <Text style={styles.badgeText}>Foto pronta para envio</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.fallbackCard}>
            <Ionicons name="camera-outline" size={34} color="#4f46e5" />
            <Text style={styles.permTitle}>
              {cameraDenied
                ? "Permissão de Câmera Necessária"
                : "Corrigir por Foto da Galeria"}
            </Text>
            <Text style={styles.permText}>
              {cameraDenied
                ? "Autorize a câmera para corrigir ao vivo ou escolha uma foto da galeria abaixo."
                : "Escolha a prova aplicada e envie uma foto do cartão-resposta para corrigir automaticamente."}
            </Text>
            {cameraDenied ? (
              <Pressable onPress={() => void requestPermission()} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Permitir Câmera</Text>
              </Pressable>
            ) : null}

            <Text style={styles.jobSelectorLabel}>Qual prova você vai corrigir?</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.jobChipsRow}>
              {jobs.map((j) => {
                const active = selectedJobCode === j.publicJobCode;
                return (
                  <Pressable
                    key={j.id}
                    onPress={() => setSelectedJobCode(j.publicJobCode)}
                    style={[styles.jobChip, active && styles.jobChipActive]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[styles.jobChipText, active && styles.jobChipTextActive]}
                    >
                      {j.publicJobCode} · {j.title}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {jobs.length > 1 ? (
              <Text style={styles.scrollHint}>Deslize para o lado para ver outras provas</Text>
            ) : null}
            <TextInput
              value={selectedJobCode}
              onChangeText={setSelectedJobCode}
              autoCapitalize="characters"
              placeholder="Código da prova (ex: MP-A1B2C3)"
              placeholderTextColor="#94a3b8"
              style={styles.jobCodeInput}
            />
          </View>

          {annotatedCropUri ? (
            <View style={styles.cropCard}>
              <Text style={styles.cropTitle}>Conferência das Marcações</Text>
              <Image
                source={{ uri: annotatedCropUri }}
                style={styles.cropImage}
                resizeMode="contain"
              />
            </View>
          ) : null}
        </ScrollView>
      )}

      {/* Painel inferior compartilhado */}
      <View style={styles.bottomPanel}>
        {qrPayload?.st ? (
          <Text style={styles.studentBanner}>
            Aluno: {qrPayload.st.name} ({qrPayload.st.code})
          </Text>
        ) : qrPayload ? (
          <Text style={styles.studentBanner}>
            Folha sem nome ({qrPayload.vc}) · Discursiva: {discursiveText}
          </Text>
        ) : selectedJobCode ? (
          <Text style={styles.studentBanner}>
            Prova selecionada: {selectedJobCode}
          </Text>
        ) : null}

        {!isWeb && annotatedCropUri ? (
          <Image
            source={{ uri: annotatedCropUri }}
            style={styles.cropThumbNative}
            resizeMode="contain"
          />
        ) : null}

        {busy ? (
          <View style={styles.loadingBanner}>
            <ActivityIndicator size="small" color="#ffffff" />
            <Text style={styles.loadingText}>{busyMessage || "Corrigindo cartão-resposta..."}</Text>
          </View>
        ) : null}

        {lastResultSummary ? (
          <View style={styles.resultBox}>
            <Text style={styles.resultText}>{lastResultSummary}</Text>
          </View>
        ) : null}

        <View style={styles.controlsRow}>
          <Pressable
            onPress={() => setManualModalOpen(true)}
            disabled={!qrPayload && !lastSubmissionId}
            style={[styles.secondaryBtn, !qrPayload && !lastSubmissionId && styles.disabled]}
          >
            <Ionicons name="person-add-outline" size={16} color="#ffffff" />
            <Text style={styles.secondaryBtnText}>Aluno / Nota</Text>
          </Pressable>

          <Pressable
            onPress={() => void handlePickFromGallery()}
            disabled={busy}
            style={[styles.galleryBtn, busy && styles.disabled]}
          >
            <Ionicons name="images-outline" size={16} color="#ffffff" />
            <Text style={styles.secondaryBtnText}>Escolher Foto</Text>
          </Pressable>

          {!isWeb && permission?.granted ? (
            <Pressable
              onPress={() => void handleCaptureAndGrade()}
              disabled={!qrPayload || busy}
              style={[styles.captureBtn, (!qrPayload || busy) && styles.disabled]}
            >
              <Text style={styles.captureBtnText}>Tirar Foto e Corrigir</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Modal visible={manualModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Identificar Aluno e Nota Discursiva</Text>

            <Text style={styles.modalLabel}>Nota das Questões Discursivas</Text>
            <Text style={styles.modalHint}>
              Preencha apenas se a prova tiver questões discursivas (abertas).
            </Text>
            <TextInput
              value={discursiveText}
              onChangeText={setDiscursiveText}
              keyboardType="decimal-pad"
              style={styles.modalInput}
              placeholder="0.00"
              placeholderTextColor="#94a3b8"
            />

            <Text style={styles.modalLabel}>Selecionar Aluno</Text>
            <ScrollView style={styles.studentList}>
              {students.map((st) => {
                const selected = selectedStudentId === st.id;
                return (
                  <Pressable
                    key={st.id}
                    onPress={() => setSelectedStudentId(st.id)}
                    style={[styles.studentRow, selected && styles.studentRowSelected]}
                  >
                    <Text
                      style={[
                        styles.studentRowText,
                        selected && styles.studentRowTextSelected,
                      ]}
                    >
                      {st.enrollmentCode} — {st.fullName}
                    </Text>
                    <Ionicons
                      name={selected ? "checkmark-circle" : "ellipse-outline"}
                      size={18}
                      color={selected ? "#4f46e5" : "#94a3b8"}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setManualModalOpen(false)}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Fechar</Text>
              </Pressable>
              <Pressable
                onPress={() => void handleSaveManualPatch()}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>Salvar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0f172a" },
  cameraContainer: { flex: 1 },
  camera: { flex: 1, justifyContent: "space-between", padding: 16 },
  topStatusBar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 },
  topRowCompact: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeOnline: { backgroundColor: "#059669" },
  badgeOffline: { backgroundColor: "#d97706" },
  badgeQrOk: { backgroundColor: "#4f46e5", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeIdle: { backgroundColor: "rgba(30,41,59,0.88)", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeText: { color: "#ffffff", fontSize: 11, fontWeight: "700" },
  torchBtn: {
    marginLeft: "auto",
    backgroundColor: "rgba(15,23,42,0.8)",
    padding: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  torchBtnOn: { backgroundColor: "#eab308", borderColor: "#fef08a" },
  guideFrame: {
    alignSelf: "center",
    width: "92%",
    height: 210,
    justifyContent: "flex-end",
    alignItems: "center",
    paddingBottom: 10,
    marginBottom: 18,
  },
  corner: {
    position: "absolute",
    width: 28,
    height: 28,
    borderColor: "#818cf8",
  },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 8 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 8 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 8 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 8 },
  guideHint: {
    color: "#e2e8f0",
    fontSize: 11,
    fontWeight: "600",
    backgroundColor: "rgba(15,23,42,0.7)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  webFallbackBox: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 24,
    backgroundColor: "#f8fafc",
  },
  fallbackCard: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    alignItems: "center",
    gap: 8,
  },
  permTitle: { fontSize: 16, fontWeight: "800", color: "#0f172a", textAlign: "center" },
  permText: { fontSize: 12, color: "#475569", textAlign: "center", marginBottom: 4 },
  jobSelectorLabel: {
    alignSelf: "flex-start",
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
    marginTop: 6,
  },
  jobChipsRow: { maxHeight: 40, alignSelf: "stretch" },
  jobChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    marginRight: 8,
    maxWidth: 230,
  },
  jobChipActive: { backgroundColor: "#4f46e5", borderColor: "#4f46e5" },
  jobChipText: { fontSize: 11, fontWeight: "700", color: "#334155" },
  jobChipTextActive: { color: "#ffffff" },
  scrollHint: {
    alignSelf: "flex-start",
    fontSize: 11,
    color: "#64748b",
  },
  jobCodeInput: {
    alignSelf: "stretch",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: "#0f172a",
    backgroundColor: "#ffffff",
  },
  cropCard: {
    marginTop: 10,
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
  },
  cropTitle: { fontSize: 12, fontWeight: "700", color: "#0f172a", marginBottom: 8 },
  cropImage: { width: "100%", height: 155, borderRadius: 8, backgroundColor: "#f1f5f9" },
  cropThumbNative: { width: "100%", height: 110, borderRadius: 8, backgroundColor: "#1e293b" },
  bottomPanel: {
    backgroundColor: "#0f172a",
    padding: 14,
    gap: 8,
    borderTopWidth: 1,
    borderColor: "#1e293b",
  },
  studentBanner: { color: "#e2e8f0", fontSize: 12, fontWeight: "600" },
  loadingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#312e81",
    padding: 10,
    borderRadius: 10,
  },
  loadingText: { color: "#ffffff", fontSize: 12, fontWeight: "600" },
  resultBox: { backgroundColor: "#064e3b", padding: 10, borderRadius: 10 },
  resultText: { color: "#ecfdf5", fontSize: 12, fontWeight: "600" },
  controlsRow: { flexDirection: "row", gap: 8 },
  captureBtn: {
    flex: 1,
    backgroundColor: "#4f46e5",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  captureBtnText: { color: "#ffffff", fontWeight: "800", fontSize: 13 },
  secondaryBtn: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#334155",
    borderWidth: 1,
    borderColor: "#475569",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  galleryBtn: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#0284c7",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 12 },
  primaryBtn: {
    backgroundColor: "#4f46e5",
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 10,
  },
  primaryBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 13 },
  disabled: { opacity: 0.62 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.72)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: "80%",
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: "#0f172a", marginBottom: 12 },
  modalLabel: { fontSize: 12, fontWeight: "700", color: "#475569", marginTop: 10, marginBottom: 4 },
  modalHint: { fontSize: 11, color: "#64748b", marginBottom: 6 },
  modalInput: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: "700",
  },
  studentList: { maxHeight: 200, marginVertical: 6 },
  studentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 6,
  },
  studentRowSelected: { backgroundColor: "#e0e7ff", borderColor: "#4f46e5", borderWidth: 2 },
  studentRowText: { fontSize: 13, color: "#0f172a", fontWeight: "600", flex: 1 },
  studentRowTextSelected: { color: "#312e81", fontWeight: "700" },
  modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 12 },
});
