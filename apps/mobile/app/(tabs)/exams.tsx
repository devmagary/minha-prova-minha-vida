import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { ReleaseLevel } from "@mpmv/core";
import { fetchJobs, updateJobRelease, type MobileJobItem } from "@/lib/api";

const LEVELS: Array<{ id: ReleaseLevel; label: string }> = [
  { id: "private", label: "Privado" },
  { id: "score_only", label: "Só Nota" },
  { id: "score_and_key", label: "Nota+Gab" },
  { id: "public_key", label: "Público" },
];

export default function ExamsTabScreen() {
  const [jobs, setJobs] = useState<MobileJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setErrorMsg(null);
    try {
      const list = await fetchJobs();
      setJobs(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Falha ao carregar provas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  async function handleReleaseChange(jobId: string, level: ReleaseLevel) {
    try {
      await updateJobRelease(jobId, level);
      setJobs((prev) =>
        prev.map((j) => (j.id === jobId ? { ...j, releaseLevel: level } : j)),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao atualizar liberação.");
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#4f46e5" />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}
      <FlatList
        data={jobs}
        keyExtractor={(j) => j.id}
        contentContainerStyle={styles.listContent}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void loadJobs()} />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Nenhum lote gerado</Text>
            <Text style={styles.emptySubtitle}>
              Gere uma prova ou cartão Só Gabarito no painel Web para gerenciar aqui.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.jobCode}>{item.publicJobCode}</Text>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.meta}>
              {item.totalVariations} variações · {item.submissionCount} corrigidas
            </Text>
            <View style={styles.segmentRow}>
              {LEVELS.map((lvl) => {
                const active = item.releaseLevel === lvl.id;
                return (
                  <Pressable
                    key={lvl.id}
                    onPress={() => void handleReleaseChange(item.id, lvl.id)}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  >
                    <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                      {lvl.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f8fafc" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  errorBanner: { margin: 12, padding: 10, backgroundColor: "#fee2e2", color: "#991b1b", borderRadius: 8, fontSize: 12 },
  listContent: { padding: 14, gap: 12 },
  emptyBox: { padding: 28, alignItems: "center" },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: "#0f172a" },
  emptySubtitle: { fontSize: 13, color: "#64748b", textAlign: "center", marginTop: 6 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "#e2e8f0", gap: 6 },
  jobCode: { fontSize: 12, fontWeight: "800", color: "#4f46e5" },
  title: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  meta: { fontSize: 12, color: "#64748b" },
  segmentRow: { flexDirection: "row", gap: 6, marginTop: 6 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    alignItems: "center",
    backgroundColor: "#f8fafc",
  },
  segmentBtnActive: { backgroundColor: "#4f46e5", borderColor: "#4f46e5" },
  segmentText: { fontSize: 11, fontWeight: "700", color: "#334155" },
  segmentTextActive: { color: "#ffffff" },
});
