import React, { useCallback, useEffect, useState } from "react";
import { Tabs, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getPendingQueueCount, subscribeQueueChanges } from "@/lib/offlineQueue";

export default function TabsLayout() {
  const [pendingCount, setPendingCount] = useState(0);

  const refreshBadge = useCallback(() => {
    void getPendingQueueCount()
      .then(setPendingCount)
      .catch(() => setPendingCount(0));
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshBadge();
      const timer = setInterval(refreshBadge, 3000);
      return () => clearInterval(timer);
    }, [refreshBadge]),
  );

  useEffect(() => {
    refreshBadge();
    return subscribeQueueChanges(refreshBadge);
  }, [refreshBadge]);

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: "#0f172a" },
        headerTintColor: "#ffffff",
        tabBarActiveTintColor: "#4f46e5",
        tabBarInactiveTintColor: "#64748b",
        tabBarStyle: {
          height: 76,
          paddingTop: 6,
          paddingBottom: 8,
          backgroundColor: "#ffffff",
          borderTopColor: "#e2e8f0",
        },
        tabBarItemStyle: { paddingVertical: 0, justifyContent: "center" },
        tabBarIconStyle: { height: 24, width: 24, marginBottom: 2 },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "600",
          lineHeight: 14,
          marginTop: 0,
          marginBottom: 0,
        },
      }}
    >
      <Tabs.Screen
        name="scanner"
        options={{
          title: "Corretor de Provas",
          tabBarLabel: "Corrigir",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="scan-outline" size={Math.min(size, 22)} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="queue"
        options={{
          title: "Fila de Envio",
          tabBarLabel: "Envios",
          tabBarBadge: pendingCount > 0 ? pendingCount : undefined,
          tabBarBadgeStyle: {
            backgroundColor: "#dc2626",
            color: "#ffffff",
            fontSize: 10,
            fontWeight: "700",
            minWidth: 18,
            height: 18,
            lineHeight: 16,
          },
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="cloud-upload-outline" size={Math.min(size, 22)} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="exams"
        options={{
          title: "Provas e Notas",
          tabBarLabel: "Provas",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="document-text-outline" size={Math.min(size, 22)} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="config"
        options={{
          title: "Minha Conta",
          tabBarLabel: "Conta",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="person-circle-outline" size={Math.min(size, 22)} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
