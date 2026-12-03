import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { loginTeacher, registerTeacher, requestPasswordReset } from "@/lib/api";
import { extractTokenFromCallback } from "@/lib/authCallback";
import { loadAppSettings, saveAppSettings } from "@/lib/settings";

type AuthTab = "login" | "register" | "reset";

export default function LoginScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<AuthTab>("login");
  const [apiBaseUrl, setApiBaseUrl] = useState(
    Platform.OS === "web" ? "http://localhost:3000" : "http://192.168.0.10:3000",
  );
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  useEffect(() => {
    void loadAppSettings().then((s) => {
      setApiBaseUrl(s.apiBaseUrl);
      if (s.teacherEmail) setEmail(s.teacherEmail);
    });
  }, []);

  async function handleSubmit() {
    setErrorMsg("");
    setInfoMsg("");
    setLoading(true);
    try {
      const cleanUrl = apiBaseUrl.trim().replace(/\/+$/, "");
      if (tab === "login") {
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
        return;
      }

      if (tab === "register") {
        const res = await registerTeacher({
          apiBaseUrl: cleanUrl,
          email: email.trim(),
          password,
          displayName: displayName.trim() || undefined,
        });
        if (!res.ok) {
          setErrorMsg(res.error || "Falha ao criar conta.");
          return;
        }
        if (res.needsEmailConfirmation || !res.token) {
          setInfoMsg("Conta criada! Confirme seu e-mail antes de entrar.");
          setTab("login");
          return;
        }
        await saveAppSettings({
          apiBaseUrl: cleanUrl,
          authToken: res.token,
          teacherEmail: res.email || email.trim(),
        });
        router.replace("/(tabs)/scanner");
        return;
      }

      const res = await requestPasswordReset({
        apiBaseUrl: cleanUrl,
        email: email.trim(),
        newPassword: password || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.error || "Falha ao recuperar senha.");
        return;
      }
      setInfoMsg(res.message || "Solicitação de recuperação enviada.");
    } catch {
      setErrorMsg("Não foi possível conectar ao servidor Web.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setErrorMsg("");
    setInfoMsg("");
    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
    if (!supabaseUrl) {
      setInfoMsg(
        "Login com Google ativa automaticamente quando EXPO_PUBLIC_SUPABASE_URL está configurado.",
      );
      return;
    }

    setLoading(true);
    try {
      const redirectUri = Linking.createURL("auth/callback");
      const authUrl = `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectUri)}`;
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
      if (result.type === "success" && result.url) {
        const { accessToken, email: callbackEmail } = extractTokenFromCallback(result.url);
        if (!accessToken) {
          setErrorMsg("Não foi possível obter o token OAuth do Google.");
          return;
        }
        const cleanUrl = apiBaseUrl.trim().replace(/\/+$/, "");
        await saveAppSettings({
          apiBaseUrl: cleanUrl,
          authToken: accessToken,
          teacherEmail: callbackEmail || email.trim() || "professor@google",
        });
        router.replace("/(tabs)/scanner");
      }
    } catch {
      setErrorMsg("Falha ao abrir autenticação com Google.");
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
        <Text style={styles.kicker}>ACESSO GRATUITO DO PROFESSOR</Text>
        <Text style={styles.title}>Minha Prova Minha Vida</Text>
        <Text style={styles.subtitle}>
          Corretor OMR em tempo real e fila offline para salas sem internet.
        </Text>

        <View style={styles.tabs}>
          {(
            [
              { id: "login", label: "Entrar" },
              { id: "register", label: "Criar Conta" },
              { id: "reset", label: "Recuperar" },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.id}
              onPress={() => {
                setTab(item.id);
                setErrorMsg("");
                setInfoMsg("");
              }}
              style={[styles.tabBtn, tab === item.id && styles.tabBtnActive]}
            >
              <Text style={[styles.tabText, tab === item.id && styles.tabTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>URL do Servidor Web</Text>
        <TextInput
          value={apiBaseUrl}
          onChangeText={setApiBaseUrl}
          autoCapitalize="none"
          keyboardType="url"
          style={styles.input}
          placeholder="http://192.168.0.10:3000"
          placeholderTextColor="#94a3b8"
        />

        {tab === "register" ? (
          <>
            <Text style={styles.label}>Nome do Professor</Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              style={styles.input}
              placeholder="Prof. Ana Paula"
              placeholderTextColor="#94a3b8"
            />
          </>
        ) : null}

        <Text style={styles.label}>E-mail do Professor</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          style={styles.input}
          placeholder="professor@escola.edu.br"
          placeholderTextColor="#94a3b8"
        />

        <Text style={styles.label}>
          {tab === "reset" ? "Nova Senha (modo local)" : "Senha"}
        </Text>
        <View style={styles.passwordWrap}>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            style={styles.passwordInput}
            placeholder={tab === "register" ? "Mínimo 6 caracteres" : "Senha de acesso"}
            placeholderTextColor="#94a3b8"
          />
          <Pressable
            onPress={() => setShowPassword((v) => !v)}
            style={styles.eyeBtn}
            accessibilityLabel={showPassword ? "Ocultar senha" : "Mostrar senha"}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={20}
              color="#64748b"
            />
          </Pressable>
        </View>

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
        {infoMsg ? <Text style={styles.info}>{infoMsg}</Text> : null}

        <Pressable
          onPress={() => void handleSubmit()}
          disabled={loading}
          style={[styles.button, loading && styles.buttonDisabled]}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>
              {tab === "login"
                ? "Entrar no Corretor"
                : tab === "register"
                  ? "Criar Conta Gratuita"
                  : "Recuperar Senha"}
            </Text>
          )}
        </Pressable>

        <Pressable
          onPress={() => void handleGoogleLogin()}
          disabled={loading}
          style={styles.googleButton}
        >
          <Text style={styles.googleButtonText}>Entrar com o Google</Text>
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
    marginBottom: 14,
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    borderRadius: 10,
    padding: 4,
    marginBottom: 8,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: "center",
  },
  tabBtnActive: {
    backgroundColor: "#ffffff",
  },
  tabText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#475569",
  },
  tabTextActive: {
    color: "#4338ca",
    fontWeight: "700",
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
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: "#0f172a",
  },
  eyeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  error: {
    marginTop: 12,
    backgroundColor: "#fef2f2",
    color: "#b91c1c",
    padding: 10,
    borderRadius: 8,
    fontSize: 12,
  },
  info: {
    marginTop: 12,
    backgroundColor: "#ecfdf5",
    color: "#065f46",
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
  googleButton: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    backgroundColor: "#f8fafc",
  },
  googleButtonText: {
    color: "#0f172a",
    fontWeight: "700",
    fontSize: 14,
  },
});
