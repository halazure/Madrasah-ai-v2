export interface CompressCoverResult {
  dataUrl: string;
  width: number;
  height: number;
}

const MAX_COVER_FILE_BYTES = 10 * 1024 * 1024; // 10 MB input guard

export async function compressCoverImageFile(
  file: File,
  maxWidth = 900,
  quality = 0.82
): Promise<CompressCoverResult> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Berkas yang dipilih bukan gambar (JPG, PNG, atau WebP).");
  }
  if (file.size > MAX_COVER_FILE_BYTES) {
    throw new Error("Ukuran berkas gambar maksimal 10 MB.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gambar tidak dapat dibaca oleh peramban."));
      el.src = objectUrl;
    });

    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (naturalWidth <= 1 || naturalHeight <= 1) {
      throw new Error("Resolusi gambar terlalu kecil atau kosong.");
    }

    const scale = naturalWidth > maxWidth ? maxWidth / naturalWidth : 1;
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Kanvas peramban tidak tersedia untuk memproses sampul.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    let dataUrl = canvas.toDataURL("image/webp", quality);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", quality);
    }

    return {
      dataUrl,
      width: targetWidth,
      height: targetHeight,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
