import type { StoredConfigEntry, StoredQueuedScan } from "./mobileStorage.native";

const CONFIG_KEY = "mpmv_mobile_config_rows_v1";
const QUEUE_KEY = "mpmv_mobile_queue_rows_v1";

const memoryFallback = new Map<string, string>();

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw =
      typeof window !== "undefined" && window.localStorage
        ? window.localStorage.getItem(key)
        : memoryFallback.get(key) ?? null;
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  const raw = JSON.stringify(value);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, raw);
      return;
    }
  } catch {
    // fallback in-memory (tests/SSR)
  }
  memoryFallback.set(key, raw);
}

export async function getAllConfigEntries(): Promise<StoredConfigEntry[]> {
  const map = readJson<Record<string, string>>(CONFIG_KEY, {});
  return Object.entries(map).map(([key, value]) => ({ key, value }));
}

export async function setConfigEntry(key: string, value: string): Promise<void> {
  const map = readJson<Record<string, string>>(CONFIG_KEY, {});
  map[key] = value;
  writeJson(CONFIG_KEY, map);
}

export async function readPhotoAsBase64(photoUri: string): Promise<string> {
  if (photoUri.startsWith("data:")) {
    return photoUri.includes(",") ? photoUri.split(",").pop() || "" : photoUri;
  }
  const res = await fetch(photoUri);
  const blob = await res.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.includes(",") ? result.split(",").pop() || "" : result);
    };
    reader.onerror = () => reject(new Error("Falha ao ler imagem."));
    reader.readAsDataURL(blob);
  });
}

export async function persistQueuePhoto(tempUri: string): Promise<string> {
  if (
    tempUri.startsWith("blob:") &&
    typeof fetch !== "undefined" &&
    typeof FileReader !== "undefined"
  ) {
    try {
      const res = await fetch(tempUri);
      const blob = await res.blob();
      const dataUri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Falha ao serializar imagem local."));
        reader.onerror = () => reject(new Error("Erro ao ler blob da imagem."));
        reader.readAsDataURL(blob);
      });
      return dataUri;
    } catch {
      return tempUri;
    }
  }
  return tempUri;
}

export async function insertQueueRow(row: StoredQueuedScan): Promise<void> {
  const rows = readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
  rows.unshift(row);
  writeJson(QUEUE_KEY, rows.slice(0, 200));
}

export async function listQueueRows(): Promise<StoredQueuedScan[]> {
  return readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
}

export async function listPendingQueueRows(): Promise<StoredQueuedScan[]> {
  const rows = readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
  return rows.filter((r) => r.status === "pending" || r.status === "error").reverse();
}

export async function markQueueRowSynced(id: string, resultJson: string): Promise<void> {
  const rows = readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
  writeJson(
    QUEUE_KEY,
    rows.map((r) =>
      r.id === id ? { ...r, status: "synced" as const, result_json: resultJson, error_message: null } : r,
    ),
  );
}

export async function markQueueRowError(id: string, errorMessage: string): Promise<void> {
  const rows = readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
  writeJson(
    QUEUE_KEY,
    rows.map((r) => (r.id === id ? { ...r, status: "error" as const, error_message: errorMessage } : r)),
  );
}

export async function resetQueueRowPending(id: string): Promise<void> {
  const rows = readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
  writeJson(
    QUEUE_KEY,
    rows.map((r) =>
      r.id === id ? { ...r, status: "pending" as const, error_message: null } : r,
    ),
  );
}

export async function deleteSyncedQueueRows(): Promise<void> {
  const rows = readJson<StoredQueuedScan[]>(QUEUE_KEY, []);
  writeJson(
    QUEUE_KEY,
    rows.filter((r) => r.status !== "synced"),
  );
}
