import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import NetInfo from "@react-native-community/netinfo";
import { loadAppSettings, saveAppSettings } from "@/lib/settings";

export default function ConfigScreen() {
  const router = useRouter();
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [qrHmacSecret, setQrHmacSecret] = useState("");
  const [teacherEmail, setTeacherEmail] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    void loadAppSettings().then((s) => {
      setApiBaseUrl(s.apiBaseUrl);
      setQrHmacSecret(s.qrHmacSecret);
      setTeacherEmail(s.teacherEmail);
    });
    const unsub = NetInfo.addEventListener((state) => {
      setIsOnline(Boolean(state.isConnected));
    });
    return () => unsub();
  }, []);

  async function handleSave() {
    await saveAppSettings({
      apiBaseUrl: apiBaseUrl.trim().replace(/\/+$/, ""),
      qrHmacSecret: qrHmacSecret.trim(),
    });
    setSavedMsg("Configurações salvas localmente no SQLite.");
  }

  async function handleLogout() {
    await saveAppSettings({ authToken: "" });
    router.replace("/(auth)/login");
  }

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
          Rede atual: {isOnline ? "Conectado" : "Offline (Fila SQLite ativa)"}
        </Text>

        <Text style={styles.label}>URL Base da API Web</Text>
        <TextInput
          value={apiBaseUrl}
          onChangeText={setApiBaseUrl}
          autoCapitalize="none"
          keyboardType="url"
          style={styles.input}
        />

        <Text style={styles.label}>Segredo HMAC-SHA256 dos QR Codes</Text>
        <TextInput
          value={qrHmacSecret}
          onChangeText={setQrHmacSecret}
          autoCapitalize="none"
          secureTextEntry
          style={styles.input}
        />

        {savedMsg ? <Text style={styles.saved}>{savedMsg}</Text> : null}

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
  card: { backgroundColor: "#ffffff", borderRadius: 14, padding: 18, borderWidth: 1, borderColor: "#e2e8f0" },
  sectionTitle: { fontSize: 12, fontWeight: "700", color: "#64748b", textTransform: "uppercase" },
  valueText: { fontSize: 15, fontWeight: "700", color: "#0f172a", marginTop: 4 },
  statusText: { fontSize: 12, color: "#4f46e5", marginTop: 2, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: "700", color: "#334155", marginTop: 10, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  saved: { marginTop: 12, color: "#065f46", backgroundColor: "#d1fae5", padding: 8, borderRadius: 8, fontSize: 12 },
  saveBtn: { marginTop: 16, backgroundColor: "#4f46e5", paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  saveBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 14 },
  logoutBtn: { marginTop: 10, backgroundColor: "#fef2f2", paddingVertical: 12, borderRadius: 10, alignItems: "center", borderWidth: 1, borderColor: "#fecaca" },
  logoutBtnText: { color: "#b91c1c", fontWeight: "700", fontSize: 14 },
});
