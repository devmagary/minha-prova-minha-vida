import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import {
  clearSyncedScans,
  listQueuedScans,
  retrySingleQueuedScan,
  syncPendingScans,
  type QueuedScanRecord,
} from "@/lib/offlineQueue";

const STATUS_STYLE: Record<QueuedScanRecord["status"], { label: string; bg: string; fg: string }> = {
  pending: { label: "Aguardando internet", bg: "#fef3c7", fg: "#92400e" },
  synced: { label: "Enviada", bg: "#d1fae5", fg: "#065f46" },
  error: { label: "Tentar novamente", bg: "#fee2e2", fg: "#991b1b" },
};

export default function QueueScreen() {
  const [items, setItems] = useState<QueuedScanRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setErrorMsg(null);
    try {
      const list = await listQueuedScans();
      setItems(list);
    } catch {
      setErrorMsg("Não foi possível carregar as fotos guardadas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadQueue();
    }, [loadQueue]),
  );

  async function handleSyncNow() {
    setSyncing(true);
    try {
      await syncPendingScans();
      await loadQueue();
    } finally {
      setSyncing(false);
    }
  }

  async function handleClearSynced() {
    await clearSyncedScans();
    await loadQueue();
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
      <View style={styles.toolbar}>
        <Pressable
          onPress={() => void handleSyncNow()}
          disabled={syncing}
          style={styles.syncBtn}
        >
          <Text style={styles.syncBtnText}>
            {syncing ? "Enviando..." : "Enviar Agora"}
          </Text>
        </Pressable>
        <Pressable onPress={() => void handleClearSynced()} style={styles.clearBtn}>
          <Text style={styles.clearBtnText}>Limpar Enviadas</Text>
        </Pressable>
      </View>

      {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={() => void loadQueue()} />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Nenhuma foto aguardando envio</Text>
            <Text style={styles.emptySubtitle}>
              As fotos tiradas sem internet ficam guardadas aqui no aparelho e são enviadas
              automaticamente quando a conexão voltar.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const st = STATUS_STYLE[item.status];
          return (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.code}>{item.variationCode}</Text>
                <View style={[styles.badge, { backgroundColor: st.bg }]}>
                  <Text style={[styles.badgeText, { color: st.fg }]}>{st.label}</Text>
                </View>
              </View>
              <Text style={styles.meta}>
                Prova {item.jobCode} · Discursiva: {item.discursiveScore.toFixed(2)}
              </Text>
              {item.errorMessage ? (
                <Text style={styles.itemError}>{item.errorMessage}</Text>
              ) : null}
              {item.status === "error" ? (
                <Pressable
                  onPress={() => void retrySingleQueuedScan(item.id).then(loadQueue)}
                  style={styles.retryBtn}
                >
                  <Text style={styles.retryBtnText}>Tentar Reenvio</Text>
                </Pressable>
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
  toolbar: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    backgroundColor: "#ffffff",
    borderBottomWidth: 1,
    borderColor: "#e2e8f0",
  },
  syncBtn: {
    flex: 1,
    backgroundColor: "#4f46e5",
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  syncBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 13 },
  clearBtn: {
    backgroundColor: "#e2e8f0",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  clearBtnText: { color: "#0f172a", fontWeight: "700", fontSize: 13 },
  errorBanner: {
    margin: 12,
    padding: 10,
    backgroundColor: "#fee2e2",
    color: "#991b1b",
    borderRadius: 8,
    fontSize: 12,
  },
  listContent: { padding: 14, gap: 10 },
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
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  code: { fontSize: 14, fontWeight: "800", color: "#0f172a" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: "700" },
  meta: { fontSize: 12, color: "#475569" },
  itemError: { fontSize: 12, color: "#b91c1c" },
  retryBtn: {
    alignSelf: "flex-start",
    marginTop: 4,
    backgroundColor: "#0f172a",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: { color: "#ffffff", fontSize: 12, fontWeight: "600" },
});
