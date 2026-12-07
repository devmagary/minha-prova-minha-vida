import init, {
  detect_qr_and_fiducials_wasm,
  grade_image_wasm,
  verify_qr_hmac_wasm,
} from "/wasm/omr_core_rs.js";

let wasmReadyPromise = null;

async function ensureWasmReady() {
  if (!wasmReadyPromise) {
    wasmReadyPromise = init("/wasm/omr_core_rs_bg.wasm");
  }
  return wasmReadyPromise;
}

self.onmessage = async (event) => {
  const { id, action, imageBytes, optionsJson, qrHmacSecret, qrRaw } = event.data || {};
  if (!id) return;

  try {
    await ensureWasmReady();

    if (action === "warmup") {
      self.postMessage({ id, ok: true, resultJson: "{}" });
      return;
    }

    if (action === "verifyQr") {
      const resultJson = verify_qr_hmac_wasm(qrRaw || "", qrHmacSecret || "");
      self.postMessage({ id, ok: true, resultJson });
      return;
    }

    const bytes = imageBytes instanceof Uint8Array ? imageBytes : new Uint8Array(imageBytes);

    if (action === "detect") {
      const resultJson = detect_qr_and_fiducials_wasm(bytes, qrHmacSecret || "");
      self.postMessage({ id, ok: true, resultJson });
      return;
    }

    if (action === "grade") {
      const resultJson = grade_image_wasm(bytes, optionsJson || "{}");
      self.postMessage({ id, ok: true, resultJson });
      return;
    }

    throw new Error(`Ação desconhecida no worker OMR: ${String(action)}`);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
