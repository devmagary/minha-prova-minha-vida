import { Platform } from "react-native";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";

export const MAX_OMR_IMAGE_BYTES = 350 * 1024;

export interface CompressedPhotoResult {
  uri: string;
  sizeBytes: number;
  sizeKb: number;
  blob?: Blob;
  base64?: string;
}

async function compressOnWeb(uri: string, maxBytes: number): Promise<CompressedPhotoResult> {
  const res = await fetch(uri);
  const srcBlob = await res.blob();
  if (srcBlob.size <= maxBytes && srcBlob.type === "image/jpeg") {
    return {
      uri,
      sizeBytes: srcBlob.size,
      sizeKb: Number((srcBlob.size / 1024).toFixed(1)),
      blob: srcBlob,
    };
  }

  if (typeof document === "undefined" || typeof Image === "undefined") {
    return {
      uri,
      sizeBytes: srcBlob.size,
      sizeKb: Number((srcBlob.size / 1024).toFixed(1)),
      blob: srcBlob,
    };
  }

  const objectUrl = URL.createObjectURL(srcBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Falha ao decodificar imagem no navegador."));
      el.src = objectUrl;
    });

    for (const maxWidth of [1600, 1280, 1024]) {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.86, 0.72, 0.58, 0.45]) {
        const outBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality),
        );
        if (!outBlob) continue;
        if (outBlob.size <= maxBytes || (maxWidth === 1024 && quality === 0.45)) {
          const outUri = URL.createObjectURL(outBlob);
          return {
            uri: outUri,
            sizeBytes: outBlob.size,
            sizeKb: Number((outBlob.size / 1024).toFixed(1)),
            blob: outBlob,
          };
        }
      }
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return {
    uri,
    sizeBytes: srcBlob.size,
    sizeKb: Number((srcBlob.size / 1024).toFixed(1)),
    blob: srcBlob,
  };
}

export async function compressOmrPhoto(
  uri: string,
  maxBytes = MAX_OMR_IMAGE_BYTES,
): Promise<CompressedPhotoResult> {
  if (Platform.OS === "web") {
    return compressOnWeb(uri, maxBytes);
  }

  let bestUri = uri;
  let bestBytes = maxBytes + 1;
  let bestBase64: string | undefined;

  for (const width of [1600, 1280]) {
    for (const compress of [0.84, 0.68, 0.52]) {
      const res = await manipulateAsync(uri, [{ resize: { width } }], {
        compress,
        format: SaveFormat.JPEG,
        base64: true,
      });
      const approxBytes = res.base64 ? Math.floor((res.base64.length * 3) / 4) : maxBytes;
      bestUri = res.uri;
      bestBytes = approxBytes;
      bestBase64 = res.base64;
      if (approxBytes <= maxBytes) {
        return {
          uri: res.uri,
          sizeBytes: approxBytes,
          sizeKb: Number((approxBytes / 1024).toFixed(1)),
          base64: res.base64,
        };
      }
    }
  }

  return {
    uri: bestUri,
    sizeBytes: bestBytes,
    sizeKb: Number((bestBytes / 1024).toFixed(1)),
    base64: bestBase64,
  };
}
