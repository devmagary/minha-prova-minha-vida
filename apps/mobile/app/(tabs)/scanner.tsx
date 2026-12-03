import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
  type CameraViewProps,
} from "expo-camera";

const TypedCameraView = CameraView as unknown as React.ComponentType<
  CameraViewProps & { ref?: React.Ref<CameraView> }
>;
import NetInfo from "@react-native-community/netinfo";
import { decodeAndVerifyQrPayload, type QrExamPayload } from "@mpmv/core";
import {
  fetchJobStudents,
  patchSubmissionManual,
  uploadOmrPhoto,
  type MobileStudentItem,
} from "@/lib/api";
import { enqueueOfflineScan } from "@/lib/offlineQueue";
import { loadAppSettings } from "@/lib/settings";

export default function ScannerScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  const [qrSecret, setQrSecret] = useState("");
  const [qrRaw, setQrRaw] = useState<string | null>(null);
  const [qrPayload, setQrPayload] = useState<QrExamPayload | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(true);
  const [capturing, setCapturing] = useState(false);

  const [students, setStudents] = useState<MobileStudentItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [discursiveText, setDiscursiveText] = useState("0");
  const [lastSubmissionId, setLastSubmissionId] = useState<string | null>(null);
  const [lastResultSummary, setLastResultSummary] = useState<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);

  useEffect(() => {
    void loadAppSettings().then((s) => setQrSecret(s.qrHmacSecret));
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(Boolean(state.isConnected));
    });
    return () => unsub();
  }, []);

  function handleBarcodeScanned(result: BarcodeScanningResult) {
    if (!result.data || result.data === qrRaw) return;
    setQrRaw(result.data);
    setQrError(null);

    const decoded = decodeAndVerifyQrPayload(result.data, qrSecret);
    if (!decoded.valid) {
      setQrPayload(null);
      setQrError(`QR inválido (${decoded.reason})`);
      return;
    }

    setQrPayload(decoded.payload);
    setSelectedStudentId(decoded.payload.st?.id ?? null);
    setLastResultSummary(null);
    setLastSubmissionId(null);

    if (isOnline && !decoded.payload.st) {
      void fetchJobStudents(decoded.payload.jc)
        .then(setStudents)
        .catch(() => setStudents([]));
    }
  }

  async function handleCaptureAndGrade() {
    if (!cameraRef.current || !qrRaw || !qrPayload) return;
    setCapturing(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: 0.88 });
      if (!pic?.uri) {
        setLastResultSummary("Falha ao capturar imagem da câmera.");
        return;
      }

      const discScore = Number(discursiveText.replace(",", ".")) || 0;

      if (!isOnline) {
        await enqueueOfflineScan({
          photoUri: pic.uri,
          qrRaw,
          variationCode: qrPayload.vc,
          jobCode: qrPayload.jc,
          studentId: selectedStudentId,
          discursiveScore: discScore,
        });
        setLastResultSummary(
          `Salvo na Fila Offline SQLite (${qrPayload.vc}). Será enviado quando houver internet.`,
        );
        return;
      }

      try {
        const res = await uploadOmrPhoto({
          jobCode: qrPayload.jc,
          photoUri: pic.uri,
          studentId: selectedStudentId,
          discursiveScore: discScore,
        });
        setLastSubmissionId(res.submission.id);
        setLastResultSummary(
          `Corrigida! Obj: ${res.submission.objectiveScore.toFixed(2)} · Disc: ${res.submission.discursiveScore.toFixed(2)} · Final: ${res.submission.finalScore.toFixed(2)} / ${res.submission.maxScore.toFixed(2)}`,
        );
      } catch {
        await enqueueOfflineScan({
          photoUri: pic.uri,
          qrRaw,
          variationCode: qrPayload.vc,
          jobCode: qrPayload.jc,
          studentId: selectedStudentId,
          discursiveScore: discScore,
        });
        setLastResultSummary(
          `Sem resposta do servidor. Foto salva na Fila Offline (${qrPayload.vc}).`,
        );
      }
    } finally {
      setCapturing(false);
    }
  }

  async function handleSaveManualPatch() {
    const discScore = Number(discursiveText.replace(",", ".")) || 0;
    if (lastSubmissionId) {
      await patchSubmissionManual(lastSubmissionId, {
        studentId: selectedStudentId,
        discursiveScore: discScore,
      });
      setLastResultSummary(`Nota discursiva (${discScore.toFixed(2)}) e vínculo salvos.`);
    }
    setManualModalOpen(false);
  }

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#4f46e5" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <Text style={styles.permTitle}>Permissão de Câmera Necessária</Text>
        <Text style={styles.permText}>
          Autorize a câmera para ler o QR Code e capturar o cartão-resposta OMR.
        </Text>
        <Pressable onPress={() => void requestPermission()} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Permitir Câmera</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <TypedCameraView
        ref={cameraRef}
        style={styles.camera}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={handleBarcodeScanned}
      >
        <View style={styles.topStatusBar}>
          <View style={[styles.badge, isOnline ? styles.badgeOnline : styles.badgeOffline]}>
            <Text style={styles.badgeText}>{isOnline ? "Online" : "Modo Offline (SQLite)"}</Text>
          </View>
          {qrPayload ? (
            <View style={styles.badgeQrOk}>
              <Text style={styles.badgeText}>QR OK · {qrPayload.vc}</Text>
            </View>
          ) : (
            <View style={styles.badgeIdle}>
              <Text style={styles.badgeText}>{qrError || "Aponte para o QR + 4 marcas OMR"}</Text>
            </View>
          )}
        </View>

        <View style={styles.guideFrame} />

        <View style={styles.bottomPanel}>
          {qrPayload?.st ? (
            <Text style={styles.studentBanner}>
              Nominal: {qrPayload.st.name} ({qrPayload.st.code})
            </Text>
          ) : qrPayload ? (
            <Text style={styles.studentBanner}>
              Prova Avulsa ({qrPayload.vc}) · Nota Discursiva: {discursiveText}
            </Text>
          ) : null}

          {lastResultSummary ? (
            <View style={styles.resultBox}>
              <Text style={styles.resultText}>{lastResultSummary}</Text>
            </View>
          ) : null}

          <View style={styles.controlsRow}>
            <Pressable
              onPress={() => setManualModalOpen(true)}
              disabled={!qrPayload}
              style={[styles.secondaryBtn, !qrPayload && styles.disabled]}
            >
              <Text style={styles.secondaryBtnText}>Vincular / Discursiva</Text>
            </Pressable>

            <Pressable
              onPress={() => void handleCaptureAndGrade()}
              disabled={!qrPayload || capturing}
              style={[styles.captureBtn, (!qrPayload || capturing) && styles.disabled]}
            >
              {capturing ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.captureBtnText}>Capturar & Corrigir</Text>
              )}
            </Pressable>
          </View>
        </View>
      </TypedCameraView>

      <Modal visible={manualModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Vínculo de Aluno & Discursiva</Text>

            <Text style={styles.modalLabel}>Nota das Questões Discursivas</Text>
            <TextInput
              value={discursiveText}
              onChangeText={setDiscursiveText}
              keyboardType="decimal-pad"
              style={styles.modalInput}
              placeholder="0.00"
            />

            <Text style={styles.modalLabel}>Vincular Aluno (Prova Avulsa)</Text>
            <ScrollView style={styles.studentList}>
              {students.map((st) => (
                <Pressable
                  key={st.id}
                  onPress={() => setSelectedStudentId(st.id)}
                  style={[
                    styles.studentRow,
                    selectedStudentId === st.id && styles.studentRowSelected,
                  ]}
                >
                  <Text style={styles.studentRowText}>
                    {st.enrollmentCode} — {st.fullName}
                  </Text>
                </Pressable>
              ))}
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
                <Text style={styles.primaryBtnText}>Aplicar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000000" },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: "#f8fafc",
  },
  permTitle: { fontSize: 18, fontWeight: "700", color: "#0f172a", marginBottom: 8 },
  permText: { fontSize: 13, color: "#475569", textAlign: "center", marginBottom: 16 },
  camera: { flex: 1, justifyContent: "space-between", padding: 16 },
  topStatusBar: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeOnline: { backgroundColor: "#059669" },
  badgeOffline: { backgroundColor: "#d97706" },
  badgeQrOk: { backgroundColor: "#4f46e5", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeIdle: { backgroundColor: "rgba(15,23,42,0.75)", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeText: { color: "#ffffff", fontSize: 11, fontWeight: "700" },
  guideFrame: {
    alignSelf: "center",
    width: "92%",
    height: 190,
    borderWidth: 2,
    borderColor: "#818cf8",
    borderStyle: "dashed",
    borderRadius: 12,
  },
  bottomPanel: {
    backgroundColor: "rgba(15,23,42,0.88)",
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  studentBanner: { color: "#e2e8f0", fontSize: 12, fontWeight: "600" },
  resultBox: { backgroundColor: "#064e3b", padding: 10, borderRadius: 10 },
  resultText: { color: "#ecfdf5", fontSize: 12, fontWeight: "600" },
  controlsRow: { flexDirection: "row", gap: 10 },
  captureBtn: {
    flex: 1,
    backgroundColor: "#4f46e5",
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  captureBtnText: { color: "#ffffff", fontWeight: "800", fontSize: 14 },
  secondaryBtn: {
    backgroundColor: "#334155",
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  secondaryBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 12 },
  primaryBtn: {
    backgroundColor: "#4f46e5",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  primaryBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 14 },
  disabled: { opacity: 0.45 },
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
  modalLabel: { fontSize: 12, fontWeight: "700", color: "#475569", marginTop: 10, marginBottom: 6 },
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
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 6,
  },
  studentRowSelected: { backgroundColor: "#eef2ff", borderColor: "#4f46e5" },
  studentRowText: { fontSize: 13, color: "#0f172a", fontWeight: "600" },
  modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 12 },
});
