import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import type { ReleaseLevel } from "@mpmv/core";
import {
  fetchJobDetails,
  fetchJobs,
  updateJobRelease,
  type MobileJobItem,
  type MobileStudentItem,
  type MobileVariationItem,
} from "@/lib/api";

const LEVELS: Array<{ id: ReleaseLevel; label: string }> = [
  { id: "private", label: "Privado" },
  { id: "score_only", label: "Só Nota" },
  { id: "score_and_key", label: "Nota e Gab." },
  { id: "public_key", label: "Público" },
];

export default function ExamsTabScreen() {
  const [jobs, setJobs] = useState<MobileJobItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedJobCode, setExpandedJobCode] = useState<string | null>(null);
  const [pinsByJob, setPinsByJob] = useState<
    Record<string, Array<{ variationCode: string; variationPin: string; studentName: string }>>
  >({});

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

  useFocusEffect(
    useCallback(() => {
      void loadJobs();
    }, [loadJobs]),
  );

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

  async function handleTogglePins(jobCode: string) {
    if (expandedJobCode === jobCode) {
      setExpandedJobCode(null);
      return;
    }
    setExpandedJobCode(jobCode);
    if (!pinsByJob[jobCode]) {
      try {
        const details = await fetchJobDetails(jobCode);
        const stMap = new Map<string, MobileStudentItem>(
          details.students.map((s) => [s.id, s]),
        );
        const mapped = details.variations.map((v: MobileVariationItem) => ({
          variationCode: v.variationCode,
          variationPin: v.variationPin || "—",
          studentName: v.studentId ? stMap.get(v.studentId)?.fullName || "Aluno" : "Avulsa",
        }));
        setPinsByJob((prev) => ({ ...prev, [jobCode]: mapped }));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar PINs.");
      }
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#4f46e5" />
      </View>
    );
  }

  const filtered = jobs.filter((j) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${j.publicJobCode} ${j.title}`.toLowerCase().includes(q);
  });

  return (
    <View style={styles.root}>
      <View style={styles.searchBar}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Buscar por nome ou código da prova..."
          placeholderTextColor="#94a3b8"
          style={styles.searchInput}
        />
      </View>
      {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}
      <FlatList
        data={filtered}
        keyExtractor={(j) => j.id}
        contentContainerStyle={styles.listContent}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void loadJobs()} />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Nenhuma prova encontrada</Text>
            <Text style={styles.emptySubtitle}>
              Crie e imprima uma prova pelo site para corrigir e liberar notas por aqui.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isOpen = expandedJobCode === item.publicJobCode;
          const pins = pinsByJob[item.publicJobCode] || [];
          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.jobCode}>{item.publicJobCode}</Text>
                <Pressable
                  onPress={() => void handleTogglePins(item.publicJobCode)}
                  style={styles.pinToggleBtn}
                >
                  <Text style={styles.pinToggleText}>
                    {isOpen ? "Ocultar Códigos" : "Ver Códigos"}
                  </Text>
                </Pressable>
              </View>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.meta}>
                {item.totalVariations}{" "}
                {item.totalVariations === 1 ? "modelo" : "modelos"} · {item.submissionCount}{" "}
                {item.submissionCount === 1 ? "corrigida" : "corrigidas"}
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
              {isOpen ? (
                <View style={styles.pinsDrawer}>
                  {pins.length === 0 ? (
                    <Text style={styles.pinEmpty}>Carregando códigos dos alunos...</Text>
                  ) : (
                    pins.map((p) => (
                      <View key={p.variationCode} style={styles.pinRow}>
                        <Text style={styles.pinVar}>{p.variationCode}</Text>
                        <Text style={styles.pinStudent} numberOfLines={1}>
                          {p.studentName}
                        </Text>
                        <Text style={styles.pinCode}>PIN: {p.variationPin}</Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f8fafc" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  searchBar: {
    padding: 12,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderColor: "#e2e8f0",
  },
  searchInput: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    backgroundColor: "#f8fafc",
  },
  errorBanner: {
    margin: 12,
    padding: 10,
    backgroundColor: "#fee2e2",
    color: "#991b1b",
    borderRadius: 8,
    fontSize: 12,
  },
  listContent: { padding: 14, gap: 12 },
  emptyBox: { padding: 28, alignItems: "center" },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: "#0f172a" },
  emptySubtitle: { fontSize: 13, color: "#64748b", textAlign: "center", marginTop: 6 },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    gap: 6,
  },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  jobCode: { fontSize: 12, fontWeight: "800", color: "#4f46e5" },
  pinToggleBtn: {
    backgroundColor: "#eef2ff",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  pinToggleText: { fontSize: 11, fontWeight: "700", color: "#4338ca" },
  title: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  meta: { fontSize: 12, color: "#64748b" },
  segmentRow: { flexDirection: "row", gap: 6, marginTop: 6 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    alignItems: "center",
    backgroundColor: "#f8fafc",
  },
  segmentBtnActive: { backgroundColor: "#4f46e5", borderColor: "#4f46e5" },
  segmentText: { fontSize: 11, fontWeight: "700", color: "#334155" },
  segmentTextActive: { color: "#ffffff" },
  pinsDrawer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: "#e2e8f0",
    gap: 6,
  },
  pinEmpty: { fontSize: 12, color: "#64748b" },
  pinRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  pinVar: { fontSize: 12, fontWeight: "700", color: "#0f172a" },
  pinStudent: { flex: 1, fontSize: 12, color: "#475569" },
  pinCode: {
    fontSize: 12,
    fontWeight: "800",
    color: "#065f46",
    backgroundColor: "#d1fae5",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
});
