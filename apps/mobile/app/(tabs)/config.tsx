import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import NetInfo from "@react-native-community/netinfo";
import { testServerConnection } from "@/lib/api";
import { loadAppSettings, saveAppSettings, saveDeveloperApiUrl } from "@/lib/settings";

export default function AccountScreen() {
  const router = useRouter();
  const [teacherEmail, setTeacherEmail] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [connStatus, setConnStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const [devModalOpen, setDevModalOpen] = useState(false);
  const [devUrlDraft, setDevUrlDraft] = useState("");
  const [devSavedNotice, setDevSavedNotice] = useState("");
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void loadAppSettings().then((s) => {
      setTeacherEmail(s.teacherEmail);
      setDevUrlDraft(s.apiBaseUrl);
    });
    const unsub = NetInfo.addEventListener((state) => {
      const webOffline = Platform.OS === "web" && typeof navigator !== "undefined" && !navigator.onLine;
      setIsOnline(state.isConnected !== false && !webOffline);
    });
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const syncWebNet = () =>
        setIsOnline(typeof navigator === "undefined" ? true : navigator.onLine);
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
  }, []);

  async function handleTestConnection() {
    setTesting(true);
    setConnStatus(null);
    try {
      const res = await testServerConnection();
      setConnStatus({ ok: res.ok, text: res.message });
    } finally {
      setTesting(false);
    }
  }

  async function handleLogout() {
    await saveAppSettings({ authToken: "" });
    router.replace("/(auth)/login");
  }

  function handleVersionTap() {
    if (tapTimerRef.current) {
      clearTimeout(tapTimerRef.current);
    }
    tapCountRef.current += 1;
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      setDevSavedNotice("");
      void loadAppSettings().then((s) => {
        setDevUrlDraft(s.apiBaseUrl);
        setDevModalOpen(true);
      });
      return;
    }
    tapTimerRef.current = setTimeout(() => {
      tapCountRef.current = 0;
    }, 4000);
  }

  async function handleSaveDevUrl() {
    const next = await saveDeveloperApiUrl(devUrlDraft.trim() || null);
    setDevUrlDraft(next.apiBaseUrl);
    setDevSavedNotice(`Endereço atualizado: ${next.apiBaseUrl}`);
  }

  async function handleRestoreDefaultUrl() {
    const next = await saveDeveloperApiUrl(null);
    setDevUrlDraft(next.apiBaseUrl);
    setDevSavedNotice(`Padrão restaurado: ${next.apiBaseUrl}`);
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>CONTA CONECTADA</Text>
        <Text style={styles.valueText}>{teacherEmail || "Professor"}</Text>
        <View style={styles.statusRow}>
          <View style={[styles.dot, isOnline ? styles.dotOnline : styles.dotOffline]} />
          <Text style={styles.statusText}>
            {isOnline
              ? "Conectado — pronto para corrigir"
              : "Sem internet — fotos salvas no aparelho"}
          </Text>
        </View>

        <Text style={styles.helperText}>
          A sincronização com o site e a fila de envio acontecem automaticamente.
        </Text>

        {connStatus ? (
          <Text style={connStatus.ok ? styles.saved : styles.errBox}>{connStatus.text}</Text>
        ) : null}

        <Pressable
          onPress={() => void handleTestConnection()}
          disabled={testing}
          style={styles.testBtn}
        >
          <Text style={styles.testBtnText}>
            {testing ? "Verificando conexão..." : "Verificar Conexão"}
          </Text>
        </Pressable>

        <Pressable onPress={() => void handleLogout()} style={styles.logoutBtn}>
          <Text style={styles.logoutBtnText}>Sair da Conta</Text>
        </Pressable>
      </View>

      <Pressable onPress={handleVersionTap} style={styles.versionBtn}>
        <Text style={styles.versionText}>Minha Prova Minha Vida · Versão 1.0</Text>
      </Pressable>

      <Modal visible={devModalOpen} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Opções de Desenvolvedor</Text>
            <Text style={styles.modalLabel}>Endereço do servidor de teste</Text>
            <TextInput
              value={devUrlDraft}
              onChangeText={setDevUrlDraft}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://minha-prova-minha-vida.vercel.app"
              placeholderTextColor="#94a3b8"
              style={styles.input}
            />
            {devSavedNotice ? <Text style={styles.saved}>{devSavedNotice}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable onPress={() => void handleRestoreDefaultUrl()} style={styles.restoreBtn}>
                <Text style={styles.restoreBtnText}>Restaurar padrão</Text>
              </Pressable>
              <Pressable onPress={() => void handleSaveDevUrl()} style={styles.saveDevBtn}>
                <Text style={styles.saveDevBtnText}>Salvar</Text>
              </Pressable>
              <Pressable onPress={() => setDevModalOpen(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>Fechar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16, backgroundColor: "#f8fafc", justifyContent: "space-between" },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  sectionTitle: { fontSize: 12, fontWeight: "700", color: "#64748b", letterSpacing: 0.5 },
  valueText: { fontSize: 16, fontWeight: "700", color: "#0f172a", marginTop: 6 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  dot: { width: 10, height: 10, borderRadius: 999 },
  dotOnline: { backgroundColor: "#059669" },
  dotOffline: { backgroundColor: "#d97706" },
  statusText: { fontSize: 13, fontWeight: "600", color: "#334155", flex: 1 },
  helperText: { fontSize: 12, color: "#64748b", marginTop: 10, lineHeight: 18 },
  saved: {
    marginTop: 12,
    color: "#065f46",
    backgroundColor: "#d1fae5",
    padding: 10,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: "600",
  },
  errBox: {
    marginTop: 12,
    color: "#991b1b",
    backgroundColor: "#fee2e2",
    padding: 10,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: "600",
  },
  testBtn: {
    marginTop: 18,
    backgroundColor: "#eef2ff",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#c7d2fe",
  },
  testBtnText: { color: "#4338ca", fontWeight: "700", fontSize: 14 },
  logoutBtn: {
    marginTop: 10,
    backgroundColor: "#fef2f2",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#fecaca",
  },
  logoutBtnText: { color: "#b91c1c", fontWeight: "700", fontSize: 14 },
  versionBtn: { alignItems: "center", paddingVertical: 14 },
  versionText: { fontSize: 12, color: "#94a3b8", fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.7)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 18,
  },
  modalTitle: { fontSize: 16, fontWeight: "800", color: "#0f172a" },
  modalLabel: { fontSize: 12, fontWeight: "700", color: "#475569", marginTop: 12, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: "#0f172a",
  },
  modalActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14, justifyContent: "flex-end" },
  restoreBtn: {
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
  },
  restoreBtnText: { color: "#334155", fontSize: 12, fontWeight: "700" },
  saveDevBtn: {
    backgroundColor: "#4f46e5",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  saveDevBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
  closeBtn: {
    backgroundColor: "#334155",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
  },
  closeBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
});
