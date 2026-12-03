export const MAX_COMPRESSED_IMAGE_BYTES = 350 * 1024;

export interface CompressedImageResult {
  dataUri: string;
  sizeBytes: number;
  sizeKb: number;
  width: number;
  height: number;
}

function estimateBase64Bytes(dataUri: string): number {
  const commaIdx = dataUri.indexOf(",");
  if (commaIdx < 0) return dataUri.length;
  const b64 = dataUri.slice(commaIdx + 1);
  return Math.floor((b64.length * 3) / 4);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Falha ao ler arquivo de imagem."));
    };
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Arquivo de imagem inválido ou corrompido."));
    img.src = src;
  });
}

/**
 * Comprime qualquer imagem no navegador para ficar estritamente abaixo de 350 KB,
 * garantindo compatibilidade com o limite de 4,5 MB da Vercel Hobby e cota Free do Supabase.
 */
export async function compressImageUnderLimit(
  file: File,
  maxBytes: number = MAX_COMPRESSED_IMAGE_BYTES,
  maxDimension: number = 1400,
): Promise<CompressedImageResult> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Selecione apenas arquivos de imagem válidos (PNG, JPEG, WebP ou SVG).");
  }

  const originalDataUri = await readAsDataUrl(file);
  const originalBytes = estimateBase64Bytes(originalDataUri);

  // SVG pequeno ou imagem já abaixo de 350 KB sem necessidade de reamostragem
  if (file.type === "image/svg+xml") {
    if (originalBytes > maxBytes) {
      throw new Error("SVG acima de 350 KB. Exporte como PNG/JPEG ou reduza o tamanho do vetor.");
    }
    return {
      dataUri: originalDataUri,
      sizeBytes: originalBytes,
      sizeKb: Number((originalBytes / 1024).toFixed(1)),
      width: 0,
      height: 0,
    };
  }

  const img = await loadHtmlImage(originalDataUri);
  let targetW = img.naturalWidth || img.width || 800;
  let targetH = img.naturalHeight || img.height || 600;

  if (originalBytes <= maxBytes && targetW <= maxDimension && targetH <= maxDimension) {
    return {
      dataUri: originalDataUri,
      sizeBytes: originalBytes,
      sizeKb: Number((originalBytes / 1024).toFixed(1)),
      width: targetW,
      height: targetH,
    };
  }

  if (targetW > maxDimension || targetH > maxDimension) {
    const scale = Math.min(maxDimension / targetW, maxDimension / targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Contexto Canvas indisponível no navegador.");
  }

  let bestUri = originalDataUri;
  let bestBytes = originalBytes;

  for (let dimPass = 0; dimPass < 4; dimPass++) {
    canvas.width = targetW;
    canvas.height = targetH;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const quality of [0.85, 0.72, 0.58, 0.45]) {
      const candidate = canvas.toDataURL("image/jpeg", quality);
      const bytes = estimateBase64Bytes(candidate);
      bestUri = candidate;
      bestBytes = bytes;
      if (bytes <= maxBytes) {
        return {
          dataUri: candidate,
          sizeBytes: bytes,
          sizeKb: Number((bytes / 1024).toFixed(1)),
          width: targetW,
          height: targetH,
        };
      }
    }

    targetW = Math.max(240, Math.round(targetW * 0.72));
    targetH = Math.max(180, Math.round(targetH * 0.72));
  }

  if (bestBytes > maxBytes) {
    throw new Error("Não foi possível comprimir a imagem para até 350 KB.");
  }

  return {
    dataUri: bestUri,
    sizeBytes: bestBytes,
    sizeKb: Number((bestBytes / 1024).toFixed(1)),
    width: targetW,
    height: targetH,
  };
}
