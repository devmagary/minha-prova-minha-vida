import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { loginTeacher } from "@/lib/api";
import { loadAppSettings, saveAppSettings } from "@/lib/settings";

export default function LoginScreen() {
  const router = useRouter();
  const [apiBaseUrl, setApiBaseUrl] = useState("http://192.168.0.10:3000");
  const [email, setEmail] = useState("dev.magary@gmail.com");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    void loadAppSettings().then((s) => {
      setApiBaseUrl(s.apiBaseUrl);
      setEmail(s.teacherEmail);
    });
  }, []);

  async function handleLogin() {
    setErrorMsg("");
    setLoading(true);
    try {
      const cleanUrl = apiBaseUrl.trim().replace(/\/+$/, "");
      const res = await loginTeacher({
        apiBaseUrl: cleanUrl,
        email: email.trim(),
        password,
      });
      if (!res.ok || !res.token) {
        setErrorMsg(res.error || "Credenciais inválidas.");
        return;
      }
      await saveAppSettings({
        apiBaseUrl: cleanUrl,
        authToken: res.token,
        teacherEmail: res.email || email.trim(),
      });
      router.replace("/(tabs)/scanner");
    } catch {
      setErrorMsg("Não foi possível conectar ao servidor Web.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <Text style={styles.kicker}>USO PARTICULAR</Text>
        <Text style={styles.title}>Minha Prova Minha Vida</Text>
        <Text style={styles.subtitle}>
          Corretor OMR em tempo real e fila offline para salas sem internet.
        </Text>

        <Text style={styles.label}>URL do Servidor Web</Text>
        <TextInput
          value={apiBaseUrl}
          onChangeText={setApiBaseUrl}
          autoCapitalize="none"
          keyboardType="url"
          style={styles.input}
          placeholder="http://192.168.0.10:3000"
        />

        <Text style={styles.label}>E-mail do Professor (Allowlist)</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          style={styles.input}
        />

        <Text style={styles.label}>Senha</Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          style={styles.input}
          placeholder="Senha de acesso"
        />

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

        <Pressable
          onPress={() => void handleLogin()}
          disabled={loading}
          style={[styles.button, loading && styles.buttonDisabled]}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>Entrar no Corretor</Text>
          )}
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: "#0f172a",
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 22,
  },
  kicker: {
    fontSize: 11,
    fontWeight: "700",
    color: "#4f46e5",
    letterSpacing: 1,
  },
  title: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 4,
  },
  subtitle: {
    fontSize: 13,
    color: "#64748b",
    marginTop: 4,
    marginBottom: 18,
  },
  label: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0f172a",
  },
  error: {
    marginTop: 12,
    backgroundColor: "#fef2f2",
    color: "#b91c1c",
    padding: 10,
    borderRadius: 8,
    fontSize: 12,
  },
  button: {
    marginTop: 18,
    backgroundColor: "#4f46e5",
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 15,
  },
});
