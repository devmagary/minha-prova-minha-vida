import { describe, expect, it } from "vitest";
import {
  classifyOfflineSyncError,
  computeStaleJobIds,
  shouldAttemptAutoSync,
} from "../src/offline/syncRules";

describe("offline sync rules", () => {
  it("detects stale cached job IDs that were deleted on the server", () => {
    const stale = computeStaleJobIds(
      ["job-1", "job-2", "job-deleted-a", "job-deleted-b"],
      ["job-1", "job-2", "job-3"],
    );
    expect(stale).toEqual(["job-deleted-a", "job-deleted-b"]);
  });

  it("returns empty array when all cached jobs are still active", () => {
    const stale = computeStaleJobIds(["job-1", "job-2"], ["job-1", "job-2", "job-3"]);
    expect(stale).toEqual([]);
  });

  it("prunes all cached jobs when server returns empty list", () => {
    const stale = computeStaleJobIds(["job-1", "job-2"], []);
    expect(stale).toEqual(["job-1", "job-2"]);
  });

  it("classifies HTTP 404 as permanent job_deleted error", () => {
    const res = classifyOfflineSyncError(404, "Lote não encontrado.");
    expect(res.permanent).toBe(true);
    expect(res.reason).toBe("job_deleted");
    expect(res.message).toContain("excluído no servidor");
  });

  it("classifies 500/503/408 as transient retryable error", () => {
    const res = classifyOfflineSyncError(503, "Serviço indisponível");
    expect(res.permanent).toBe(false);
    expect(res.reason).toBe("transient");
    expect(res.message).toBe("Serviço indisponível");
  });

  it("skips permanent errors on auto-sync while retrying pending and transient errors", () => {
    expect(shouldAttemptAutoSync({ status: "pending" })).toBe(true);
    expect(shouldAttemptAutoSync({ status: "error", permanentError: false })).toBe(true);
    expect(shouldAttemptAutoSync({ status: "error", permanentError: true })).toBe(false);
  });
});
