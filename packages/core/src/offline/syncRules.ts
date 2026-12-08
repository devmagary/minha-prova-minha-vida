export type OfflineErrorReason = "job_deleted" | "transient";

/**
 * Retorna os IDs de lotes presentes no cache local que não existem mais
 * na lista de lotes ativos do servidor.
 */
export function computeStaleJobIds(
  cachedJobIds: Iterable<string>,
  activeServerJobIds: Iterable<string>,
): string[] {
  const activeSet = new Set(activeServerJobIds);
  const stale: string[] = [];
  for (const id of cachedJobIds) {
    if (!activeSet.has(id)) {
      stale.push(id);
    }
  }
  return stale;
}

/**
 * Classifica o erro HTTP ao sincronizar um item da fila offline.
 * 404 indica que o lote foi excluído no servidor (erro permanente, não deve tentar em loop).
 */
export function classifyOfflineSyncError(
  status: number,
  serverMessage?: string,
): {
  permanent: boolean;
  reason: OfflineErrorReason;
  message: string;
} {
  if (status === 404) {
    return {
      permanent: true,
      reason: "job_deleted",
      message: "Este lote foi excluído no servidor e não pode mais ser enviado.",
    };
  }
  return {
    permanent: false,
    reason: "transient",
    message: serverMessage?.trim() || `Erro ao enviar (${status})`,
  };
}

/**
 * Define se um item da fila offline deve ser incluído na próxima tentativa de sincronização.
 */
export function shouldAttemptAutoSync(item: {
  status: "pending" | "error";
  permanentError?: boolean;
}): boolean {
  return !item.permanentError;
}
