import React from "react";
import { Tabs } from "expo-router";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: "#0f172a" },
        headerTintColor: "#ffffff",
        tabBarActiveTintColor: "#4f46e5",
        tabBarInactiveTintColor: "#64748b",
      }}
    >
      <Tabs.Screen
        name="scanner"
        options={{
          title: "Scanner OMR",
          tabBarLabel: "Scanner",
        }}
      />
      <Tabs.Screen
        name="queue"
        options={{
          title: "Fila Offline SQLite",
          tabBarLabel: "Fila",
        }}
      />
      <Tabs.Screen
        name="exams"
        options={{
          title: "Provas e Liberação",
          tabBarLabel: "Provas",
        }}
      />
      <Tabs.Screen
        name="config"
        options={{
          title: "Configurações",
          tabBarLabel: "Config",
        }}
      />
    </Tabs>
  );
}
