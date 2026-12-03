import React, { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import NetInfo from "@react-native-community/netinfo";
import { testServerConnection } from "@/lib/api";
import { loadAppSettings, saveAppSettings } from "@/lib/settings";

export default function ConfigScreen() {
  const router = useRouter();
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [qrHmacSecret, setQrHmacSecret] = useState("");
  const [teacherEmail, setTeacherEmail] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [savedMsg, setSavedMsg] = useState("");
  const [connStatus, setConnStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void loadAppSettings().then((s) => {
      setApiBaseUrl(s.apiBaseUrl);
      setQrHmacSecret(s.qrHmacSecret);
      setTeacherEmail(s.teacherEmail);
    });
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(state.isConnected !== false);
    });
    return () => unsub();
  }, []);

  async function handleSave() {
    await saveAppSettings({
      apiBaseUrl: apiBaseUrl.trim().replace(/\/+$/, ""),
      qrHmacSecret: qrHmacSecret.trim(),
    });
    setSavedMsg(
      Platform.OS === "web"
        ? "Configurações salvas localmente no navegador."
        : "Configurações salvas localmente no SQLite.",
    );
  }

  async function handleTestConnection() {
    setTesting(true);
    setConnStatus(null);
    try {
      const clean = apiBaseUrl.trim().replace(/\/+$/, "");
      const res = await testServerConnection(clean);
      setConnStatus({ ok: res.ok, text: res.message });
    } finally {
      setTesting(false);
    }
  }

  async function handleLogout() {
    await saveAppSettings({ authToken: "" });
    router.replace("/(auth)/login");
  }

  const storageMode =
    Platform.OS === "web" ? "Web localStorage (Preview)" : "SQLite Nativo (Android/iOS)";

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Conta Conectada</Text>
        <Text style={styles.valueText}>{teacherEmail || "—"}</Text>
        <Text style={styles.statusText}>
          Rede: {isOnline ? "Conectado" : "Offline"} · Armazenamento: {storageMode}
        </Text>

        <Text style={styles.label}>URL Base da API Web</Text>
        <TextInput
          value={apiBaseUrl}
          onChangeText={setApiBaseUrl}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="http://localhost:3000"
          placeholderTextColor="#94a3b8"
          style={styles.input}
        />

        <Text style={styles.label}>Segredo HMAC-SHA256 dos QR Codes</Text>
        <TextInput
          value={qrHmacSecret}
          onChangeText={setQrHmacSecret}
          autoCapitalize="none"
          secureTextEntry
          placeholder="Segredo compartilhado com o servidor"
          placeholderTextColor="#94a3b8"
          style={styles.input}
        />

        {savedMsg ? <Text style={styles.saved}>{savedMsg}</Text> : null}
        {connStatus ? (
          <Text style={connStatus.ok ? styles.saved : styles.errBox}>{connStatus.text}</Text>
        ) : null}

        <Pressable
          onPress={() => void handleTestConnection()}
          disabled={testing}
          style={styles.testBtn}
        >
          <Text style={styles.testBtnText}>
            {testing ? "Testando conexão..." : "Testar Conexão com Servidor"}
          </Text>
        </Pressable>

        <Pressable onPress={() => void handleSave()} style={styles.saveBtn}>
          <Text style={styles.saveBtnText}>Salvar Configurações</Text>
        </Pressable>

        <Pressable onPress={() => void handleLogout()} style={styles.logoutBtn}>
          <Text style={styles.logoutBtnText}>Sair da Conta</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 16, backgroundColor: "#f8fafc" },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  sectionTitle: { fontSize: 12, fontWeight: "700", color: "#64748b", textTransform: "uppercase" },
  valueText: { fontSize: 15, fontWeight: "700", color: "#0f172a", marginTop: 4 },
  statusText: { fontSize: 12, color: "#4f46e5", marginTop: 2, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: "700", color: "#334155", marginTop: 10, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  saved: {
    marginTop: 12,
    color: "#065f46",
    backgroundColor: "#d1fae5",
    padding: 8,
    borderRadius: 8,
    fontSize: 12,
  },
  errBox: {
    marginTop: 12,
    color: "#991b1b",
    backgroundColor: "#fee2e2",
    padding: 8,
    borderRadius: 8,
    fontSize: 12,
  },
  testBtn: {
    marginTop: 16,
    backgroundColor: "#eef2ff",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#c7d2fe",
  },
  testBtnText: { color: "#4338ca", fontWeight: "700", fontSize: 14 },
  saveBtn: {
    marginTop: 10,
    backgroundColor: "#4f46e5",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  saveBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 14 },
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
});
