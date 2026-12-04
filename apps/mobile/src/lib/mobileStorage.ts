export type { StoredConfigEntry, StoredQueuedScan } from "./mobileStorage.native";
export {
  deleteSyncedQueueRows,
  getAllConfigEntries,
  insertQueueRow,
  listPendingQueueRows,
  listQueueRows,
  markQueueRowError,
  markQueueRowSynced,
  persistQueuePhoto,
  readPhotoAsBase64,
  resetQueueRowPending,
  setConfigEntry,
} from "./mobileStorage.native";
