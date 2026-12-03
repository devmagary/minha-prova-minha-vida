import React, { useCallback, useEffect, useState } from "react";
import { Tabs, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { getPendingQueueCount } from "@/lib/offlineQueue";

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
  }, [refreshBadge]);

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: "#0f172a" },
        headerTintColor: "#ffffff",
        tabBarActiveTintColor: "#4f46e5",
        tabBarInactiveTintColor: "#64748b",
        tabBarStyle: { height: 60, paddingBottom: 6, paddingTop: 4 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      <Tabs.Screen
        name="scanner"
        options={{
          title: "Scanner OMR",
          tabBarLabel: "Scanner",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="scan-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="queue"
        options={{
          title: "Fila Offline",
          tabBarLabel: "Fila",
          tabBarBadge: pendingCount > 0 ? pendingCount : undefined,
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="cloud-upload-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="exams"
        options={{
          title: "Provas e Liberação",
          tabBarLabel: "Provas",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="document-text-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="config"
        options={{
          title: "Configurações",
          tabBarLabel: "Config",
          tabBarIcon: ({ color, size }: { color: string; size: number }) => (
            <Ionicons name="settings-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
