/**
 * Deteksi sudut sampul otomatis dengan OpenCV.js (npm, bukan CDN).
 *
 * Pustaka dimuat LAZY via dynamic import() hanya saat editor Mode Scan
 * dibuka, agar bundle utama dan loading awal aplikasi tidak membengkak.
 * OpenCV.js di sini berupa satu berkas JS (wasm ter-embed, tanpa berkas
 * .wasm eksternal), sehingga ikut ter-bundle ke dist dan tetap jalan
 * offline lewat service worker — sama seperti aset aplikasi lainnya.
 *
 * Alur deteksi: turunkan resolusi (maks 800px) -> grayscale ->
 * Gaussian blur -> Canny -> findContours -> approxPolyDP -> ambil
 * segi-empat konveks terbesar -> urutkan sudut -> petakan kembali ke
 * koordinat resolusi penuh.
 *
 * Deteksi HANYA menentukan posisi awal handle; pengguna selalu bisa
 * menggeser sudut secara manual, dan bila tidak ada segi-empat yang
 * meyakinkan, pemanggil memakai quad bawaan (persegi inset).
 *
 * Bagian murni (pengurutan sudut, pemetaan koordinat, pemilihan quad,
 * downscale) dipisah agar bisa diuji tanpa OpenCV.
 */

import type { PixelBuffer, ScanPoint, ScanQuad } from "./scanCover";

/* ------------------------------------------------------------------ */
/* Antarmuka minimal ke API OpenCV.js (tanpa `any`)                   */
/* ------------------------------------------------------------------ */

export interface CvMatLike {
  readonly rows: number;
  readonly cols: number;
  readonly data: Uint8Array;
  readonly data32S: Int32Array;
  delete(): void;
}

export interface CvSizeLike {
  readonly width: number;
  readonly height: number;
}

export interface CvMatVectorLike {
  size(): number;
  get(index: number): CvMatLike;
  delete(): void;
}

export interface CvApi {
  readonly CV_8UC1: number;
  readonly CV_8UC4: number;
  readonly COLOR_RGBA2GRAY: number;
  readonly RETR_EXTERNAL: number;
  readonly CHAIN_APPROX_SIMPLE: number;
  matFromArray(rows: number, cols: number, type: number, array: Uint8Array): CvMatLike;
  cvtColor(src: CvMatLike, dst: CvMatLike, code: number): void;
  GaussianBlur(src: CvMatLike, dst: CvMatLike, ksize: CvSizeLike, sigmaX: number): void;
  Canny(src: CvMatLike, dst: CvMatLike, threshold1: number, threshold2: number): void;
  findContours(
    image: CvMatLike,
    contours: CvMatVectorLike,
    hierarchy: CvMatLike,
    mode: number,
    method: number
  ): void;
  contourArea(contour: CvMatLike): number;
  arcLength(curve: CvMatLike, closed: boolean): number;
  approxPolyDP(curve: CvMatLike, approx: CvMatLike, epsilon: number, closed: boolean): void;
  isContourConvex(contour: CvMatLike): boolean;
  getBuildInformation(): string;
  Mat: new () => CvMatLike;
  Size: new (width: number, height: number) => CvSizeLike;
  MatVector: new () => CvMatVectorLike;
  onRuntimeInitialized?: (() => void) | undefined;
}

function isCvApi(value: unknown): value is CvApi {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.Mat === "function" && typeof v.Canny === "function";
}

let cvPromise: Promise<CvApi> | null = null;

/**
 * Muat OpenCV.js secara lazy. Hasilnya di-cache; bila gagal, cache
 * dikosongkan agar percobaan berikutnya bisa mencoba lagi.
 */
export function loadOpenCv(): Promise<CvApi> {
  if (!cvPromise) {
    cvPromise = (async (): Promise<CvApi> => {
      const mod = (await import("@techstark/opencv-js")) as unknown as {
        default?: unknown;
      };
      const candidate = mod.default ?? mod;
      if (candidate instanceof Promise) {
        return (await candidate) as CvApi;
      }
      if (isCvApi(candidate)) {
        return candidate;
      }
      // Bentuk ketiga (UMD klasik): tunggu onRuntimeInitialized.
      await new Promise<void>((resolve) => {
        const holder = candidate as { onRuntimeInitialized?: (() => void) | undefined };
        holder.onRuntimeInitialized = () => resolve();
      });
      return candidate as CvApi;
    })();
    cvPromise.catch(() => {
      cvPromise = null;
    });
  }
  return cvPromise;
}

/* ------------------------------------------------------------------ */
/* Fungsi murni (dapat diuji tanpa OpenCV)                             */
/* ------------------------------------------------------------------ */

/**
 * Urutkan 4 titik menjadi [kiri-atas, kanan-atas, kanan-bawah, kiri-bawah]
 * (jumlah x+y terkecil = kiri-atas, terbesar = kanan-bawah;
 * selisih x-y terbesar = kanan-atas, terkecil = kiri-bawah).
 * Null bila jumlah titik bukan 4.
 */
export function orderQuadCorners(points: ScanPoint[]): ScanQuad | null {
  if (points.length !== 4) return null;
  const sums = points.map((p) => p.x + p.y);
  const diffs = points.map((p) => p.x - p.y);
  const tl = points[sums.indexOf(Math.min(...sums))];
  const br = points[sums.indexOf(Math.max(...sums))];
  const tr = points[diffs.indexOf(Math.max(...diffs))];
  const bl = points[diffs.indexOf(Math.min(...diffs))];
  return [tl, tr, br, bl];
}

/** Petakan quad dari koordinat gambar kecil ke koordinat resolusi penuh. */
export function mapQuadToScale(quad: ScanQuad, scaleX: number, scaleY: number): ScanQuad {
  return quad.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })) as ScanQuad;
}

/** Luas poligon (shoelace). */
export function quadArea(quad: ScanQuad): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** Cek konveks: semua perkalian silang sisi berturut-turut bertanda sama. */
export function isConvexQuad(quad: ScanQuad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const c = quad[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) continue;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
}

export interface ContourCandidate {
  points: ScanPoint[];
  area: number;
}

/**
 * Pilih segi-empat terbaik dari daftar kandidat kontur: harus 4 titik,
 * konveks, dan luasnya meyakinkan (di antara `minAreaRatio` dan 98% luas
 * citra — tepi bingkai foto sendiri bukan sampul). Ambil yang terluas.
 */
export function pickQuadFromContours(
  candidates: ContourCandidate[],
  imageArea: number,
  minAreaRatio = 0.12
): ScanQuad | null {
  let best: ScanQuad | null = null;
  let bestArea = 0;
  for (const candidate of candidates) {
    if (candidate.points.length !== 4) continue;
    const ordered = orderQuadCorners(candidate.points);
    if (!ordered) continue;
    if (!isConvexQuad(ordered)) continue;
    const area = quadArea(ordered);
    const ratio = area / imageArea;
    if (ratio < minAreaRatio || ratio > 0.98) continue;
    if (area > bestArea) {
      bestArea = area;
      best = ordered;
    }
  }
  return best;
}

/**
 * Turunkan resolusi buffer dengan rata-rata blok (box average) agar
 * deteksi murah. Mengembalikan buffer kecil + faktor skala
 * (koordinat kecil × 1/scale = koordinat penuh).
 */
export function downscaleBuffer(
  buf: PixelBuffer,
  maxSide: number
): { buffer: PixelBuffer; scale: number } {
  const longest = Math.max(buf.width, buf.height);
  if (longest <= maxSide) {
    return { buffer: buf, scale: 1 };
  }
  const scale = maxSide / longest;
  const outW = Math.max(1, Math.round(buf.width * scale));
  const outH = Math.max(1, Math.round(buf.height * scale));
  const out = new Uint8ClampedArray(outW * outH * 4);
  const stepX = buf.width / outW;
  const stepY = buf.height / outH;
  for (let y = 0; y < outH; y++) {
    const y0 = Math.floor(y * stepY);
    const y1 = Math.max(y0 + 1, Math.min(buf.height, Math.floor((y + 1) * stepY)));
    for (let x = 0; x < outW; x++) {
      const x0 = Math.floor(x * stepX);
      const x1 = Math.max(x0 + 1, Math.min(buf.width, Math.floor((x + 1) * stepX)));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const idx = (sy * buf.width + sx) * 4;
          r += buf.data[idx];
          g += buf.data[idx + 1];
          b += buf.data[idx + 2];
          a += buf.data[idx + 3];
          n++;
        }
      }
      const o = (y * outW + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = a / n;
    }
  }
  return { buffer: { data: out, width: outW, height: outH }, scale };
}

/* ------------------------------------------------------------------ */
/* Deteksi dengan OpenCV                                               */
/* ------------------------------------------------------------------ */

export interface DetectedQuad {
  quad: ScanQuad;
  /** Luas quad relatif terhadap luas citra (0..1). */
  areaRatio: number;
}

export interface DetectCoverQuadOptions {
  /** Sisi terpanjang citra untuk deteksi (default 800). */
  maxSide?: number;
  /** Batas waktu muat + deteksi (default 20000 ms). */
  timeoutMs?: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * Deteksi sudut sampul pada `src`. Mengembalikan null bila OpenCV gagal
 * dimuat, waktu habis, atau tidak ada segi-empat yang meyakinkan —
 * pemanggil lalu memakai quad bawaan.
 */
export async function detectCoverQuad(
  src: PixelBuffer,
  options: DetectCoverQuadOptions = {}
): Promise<DetectedQuad | null> {
  const maxSide = options.maxSide ?? 800;
  const timeoutMs = options.timeoutMs ?? 20000;
  const { buffer: small, scale } = downscaleBuffer(src, maxSide);
  const imageArea = small.width * small.height;

  let cv: CvApi;
  try {
    cv = await withTimeout(loadOpenCv(), timeoutMs, "Memuat OpenCV terlalu lama.");
  } catch {
    return null;
  }

  const rgba = new Uint8Array(small.data.buffer, small.data.byteOffset, small.data.byteLength);
  const srcMat = cv.matFromArray(small.height, small.width, cv.CV_8UC4, rgba);
  const gray = new cv.Mat();
  const blur = new cv.Mat();
  const edges = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  try {
    cv.cvtColor(srcMat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
    cv.Canny(blur, edges, 50, 150);
    cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const candidates: ContourCandidate[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      try {
        const area = cv.contourArea(contour);
        if (area < 1) continue;
        const peri = cv.arcLength(contour, true);
        const approx = new cv.Mat();
        try {
          cv.approxPolyDP(contour, approx, 0.02 * peri, true);
          if (approx.rows !== 4) continue;
          const points: ScanPoint[] = [];
          for (let k = 0; k < 4; k++) {
            points.push({ x: approx.data32S[k * 2], y: approx.data32S[k * 2 + 1] });
          }
          candidates.push({ points, area });
        } finally {
          approx.delete();
        }
      } finally {
        contour.delete();
      }
    }
    const picked = pickQuadFromContours(candidates, imageArea);
    if (!picked) return null;
    const quad = mapQuadToScale(picked, 1 / scale, 1 / scale);
    return { quad, areaRatio: quadArea(picked) / imageArea };
  } catch {
    return null;
  } finally {
    srcMat.delete();
    gray.delete();
    blur.delete();
    edges.delete();
    contours.delete();
    hierarchy.delete();
  }
}
