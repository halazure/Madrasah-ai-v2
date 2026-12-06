/**
 * Mode Scan — membuat foto sampul hasil jepretan HP terlihat seperti scan nyata.
 *
 * Masalah yang diselesaikan: foto dari HP biasanya miring (perspektif),
 * pencahayaan tidak rata (bayangan / silau), warna kusam, dan tepi tidak
 * terpotong rapi. Pipeline di sini — semuanya client-side, tanpa API:
 *
 *   1. Warp perspektif (homografi) dari 4 titik sudut pilihan pengguna ke
 *      persegi 3:4, dengan inverse mapping + sampling bilinear.
 *   2. Perataan pencahayaan: iluminasi latar diestimasi via downscale +
 *      blur kuat, lalu citra dibagi dengan iluminasi tersebut (per kanal).
 *   3. Auto-levels: regangkan histogram (persentil ~1–99).
 *   4. Unsharp mask ringan.
 *
 * Output: 1200×1600 (3:4), WebP kualitas 0.9 — format yang sama dengan
 * penyimpanan sampul saat ini (dataUrl di `coverImage`).
 *
 * Inti matematika di sini murni (tanpa DOM) agar bisa diuji dengan
 * `tsx --test`. Hanya helper di bagian bawah yang menyentuh DOM
 * (canvas / File / Image) dan tidak dipakai oleh tes unit.
 */

export interface ScanPoint {
  x: number;
  y: number;
}

/** Buffer piksel polos (bukan ImageData) agar bisa dipakai di Node maupun browser. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Urutan titik sudut: [kiri-atas, kanan-atas, kanan-bawah, kiri-bawah]. */
export type ScanQuad = [ScanPoint, ScanPoint, ScanPoint, ScanPoint];

export const SCAN_OUTPUT_WIDTH = 1200;
export const SCAN_OUTPUT_HEIGHT = 1600;
export const SCAN_OUTPUT_QUALITY = 0.9;
export const SCAN_PREVIEW_WIDTH = 480;
export const SCAN_PREVIEW_HEIGHT = 640;
/** Sisi terpanjang foto sumber diturunkan ke batas ini sebelum warp (hemat RAM HP). */
export const SCAN_MAX_SOURCE_SIDE = 2000;
export const SCAN_MAX_FILE_BYTES = 10 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Aljabar linear murni                                                */
/* ------------------------------------------------------------------ */

/**
 * Selesaikan A·x = b (matriks persegi) dengan eliminasi Gauss + partial pivoting.
 * Mengembalikan null bila matriks singular.
 */
export function solveLinearSystem(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      const tmp = m[col];
      m[col] = m[pivot];
      m[pivot] = tmp;
    }
    for (let r = col + 1; r < n; r++) {
      const factor = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = m[r][n];
    for (let c = r + 1; c < n; c++) sum -= m[r][c] * x[c];
    x[r] = sum / m[r][r];
  }
  return x;
}

/**
 * Hitung homografi 3×3 (8 derajat kebebasan, h[8] = 1) yang memetakan
 * `src` ke `dst`. Mengembalikan null bila titik-titiknya degenerat
 * (mis. tiga titik segaris) sehingga tidak ada solusi unik.
 */
export function computeHomography(src: ScanQuad, dst: ScanQuad): number[] | null {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const solved = solveLinearSystem(a, b);
  if (!solved) return null;
  return [...solved, 1];
}

/** Invers matriks 3×3 (disimpan baris-per-baris, 9 elemen). Null bila singular. */
export function invertHomography3x3(h: number[]): number[] | null {
  const [a, b, c, d, e, f, g, i, j] = h;
  const det = a * (e * j - f * i) - b * (d * j - f * g) + c * (d * i - e * g);
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  return [
    (e * j - f * i) * inv,
    (c * i - b * j) * inv,
    (b * f - c * e) * inv,
    (f * g - d * j) * inv,
    (a * j - c * g) * inv,
    (c * d - a * f) * inv,
    (d * i - e * g) * inv,
    (b * g - a * i) * inv,
    (a * e - b * d) * inv,
  ];
}

/** Terapkan homografi ke satu titik (dengan pembagian perspektif). */
export function applyHomography(h: number[], x: number, y: number): ScanPoint {
  const w = h[6] * x + h[7] * y + h[8];
  if (Math.abs(w) < 1e-12) return { x: Number.NaN, y: Number.NaN };
  return {
    x: (h[0] * x + h[1] * y + h[2]) / w,
    y: (h[3] * x + h[4] * y + h[5]) / w,
  };
}

/* ------------------------------------------------------------------ */
/* Sampling & util piksel murni                                        */
/* ------------------------------------------------------------------ */

/** Sampling bilinear; di luar batas mengembalikan putih (latar scan). */
export function sampleBilinear(
  buf: PixelBuffer,
  x: number,
  y: number
): [number, number, number, number] {
  const { data, width, height } = buf;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const read = (px: number, py: number): [number, number, number, number] => {
    if (px < 0 || py < 0 || px >= width || py >= height) return [255, 255, 255, 255];
    const idx = (py * width + px) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
  };
  const c00 = read(x0, y0);
  const c10 = read(x0 + 1, y0);
  const c01 = read(x0, y0 + 1);
  const c11 = read(x0 + 1, y0 + 1);
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const top = c00[k] + (c10[k] - c00[k]) * fx;
    const bottom = c01[k] + (c11[k] - c01[k]) * fx;
    out[k] = top + (bottom - top) * fy;
  }
  return out;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/** Buat buffer kosong (terisi putih). */
export function createPixelBuffer(width: number, height: number): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = 255;
  }
  return { data, width, height };
}

/* ------------------------------------------------------------------ */
/* Warp perspektif (chunked agar UI tidak nge-freeze)                  */
/* ------------------------------------------------------------------ */

export interface WarpProgress {
  phase: "warp" | "flatten" | "levels" | "sharpen" | "done";
  /** 0..1 untuk keseluruhan pipeline. */
  fraction: number;
}

export type ScanProgressCallback = (progress: WarpProgress) => void;

const YIELD_EVERY_ROWS = 80;

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Warp `src` dari `quad` (koordinat piksel sumber) ke persegi tujuan
 * `dstWidth`×`dstHeight` dengan inverse mapping + sampling bilinear.
 * Dikerjakan per blok baris dengan jeda agar UI tetap responsif.
 * Mengembalikan null bila homografi tidak dapat dihitung.
 */
export async function warpPerspective(
  src: PixelBuffer,
  quad: ScanQuad,
  dstWidth: number,
  dstHeight: number,
  onProgress?: (fraction: number) => void
): Promise<PixelBuffer | null> {
  const dst: ScanQuad = [
    { x: 0, y: 0 },
    { x: dstWidth, y: 0 },
    { x: dstWidth, y: dstHeight },
    { x: 0, y: dstHeight },
  ];
  const h = computeHomography(quad, dst);
  if (!h) return null;
  const hInv = invertHomography3x3(h);
  if (!hInv) return null;

  const out = createPixelBuffer(dstWidth, dstHeight);
  const outData = out.data;
  for (let y0 = 0; y0 < dstHeight; y0 += YIELD_EVERY_ROWS) {
    const yEnd = Math.min(dstHeight, y0 + YIELD_EVERY_ROWS);
    for (let y = y0; y < yEnd; y++) {
      for (let x = 0; x < dstWidth; x++) {
        // Pusat piksel tujuan -> koordinat sumber.
        const p = applyHomography(hInv, x + 0.5, y + 0.5);
        const idx = (y * dstWidth + x) * 4;
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          outData[idx] = 255;
          outData[idx + 1] = 255;
          outData[idx + 2] = 255;
          outData[idx + 3] = 255;
          continue;
        }
        const [r, g, b, a] = sampleBilinear(src, p.x - 0.5, p.y - 0.5);
        outData[idx] = r;
        outData[idx + 1] = g;
        outData[idx + 2] = b;
        outData[idx + 3] = a;
      }
    }
    onProgress?.(yEnd / dstHeight);
    await yieldToUi();
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Perataan pencahayaan                                                */
/* ------------------------------------------------------------------ */

/**
 * Ratakan pencahayaan yang tidak merata (bayangan / silau).
 * Iluminasi latar diestimasi dari downscale + blur kuat, lalu tiap kanal
 * dibagi dengan iluminasi tersebut. Faktor koreksi dibatasi agar noise di
 * daerah gelap tidak ikut terangkat berlebihan.
 */
export function flattenIllumination(buf: PixelBuffer, strength = 0.85): PixelBuffer {
  const { data, width, height } = buf;
  const gridW = 32;
  const gridH = Math.max(2, Math.round((32 * height) / width));
  // 1. Downscale: rata-rata tiap sel grid (sampel tiap piksel ke-4 agar murah).
  const grid = new Float32Array(gridW * gridH * 3);
  const gridCount = new Float32Array(gridW * gridH);
  const step = 4;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const gx = Math.min(gridW - 1, Math.floor((x / width) * gridW));
      const gy = Math.min(gridH - 1, Math.floor((y / height) * gridH));
      const cell = (gy * gridW + gx) * 3;
      const idx = (y * width + x) * 4;
      grid[cell] += data[idx];
      grid[cell + 1] += data[idx + 1];
      grid[cell + 2] += data[idx + 2];
      gridCount[gy * gridW + gx] += 1;
    }
  }
  for (let c = 0; c < gridW * gridH; c++) {
    const n = gridCount[c] || 1;
    grid[c * 3] /= n;
    grid[c * 3 + 1] /= n;
    grid[c * 3 + 2] /= n;
  }
  // 2. Blur kuat pada grid (3 iterasi box blur radius 1, separable).
  const blurred = new Float32Array(grid);
  const tmp = new Float32Array(grid.length);
  for (let iter = 0; iter < 3; iter++) {
    // Horizontal.
    for (let gy = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++) {
        for (let k = 0; k < 3; k++) {
          const left = blurred[(gy * gridW + Math.max(0, gx - 1)) * 3 + k];
          const mid = blurred[(gy * gridW + gx) * 3 + k];
          const right = blurred[(gy * gridW + Math.min(gridW - 1, gx + 1)) * 3 + k];
          tmp[(gy * gridW + gx) * 3 + k] = (left + mid + right) / 3;
        }
      }
    }
    // Vertikal.
    for (let gy = 0; gy < gridH; gy++) {
      for (let gx = 0; gx < gridW; gx++) {
        for (let k = 0; k < 3; k++) {
          const up = tmp[(Math.max(0, gy - 1) * gridW + gx) * 3 + k];
          const mid = tmp[(gy * gridW + gx) * 3 + k];
          const down = tmp[(Math.min(gridH - 1, gy + 1) * gridW + gx) * 3 + k];
          blurred[(gy * gridW + gx) * 3 + k] = (up + mid + down) / 3;
        }
      }
    }
  }
  // 3. Rata-rata iluminasi per kanal (untuk menjaga eksposur keseluruhan).
  const meanIllum = [0, 0, 0];
  for (let c = 0; c < gridW * gridH; c++) {
    meanIllum[0] += blurred[c * 3];
    meanIllum[1] += blurred[c * 3 + 1];
    meanIllum[2] += blurred[c * 3 + 2];
  }
  meanIllum[0] /= gridW * gridH;
  meanIllum[1] /= gridW * gridH;
  meanIllum[2] /= gridW * gridH;

  // 4. Bagi tiap piksel dengan iluminasi (bilinear dari grid), faktor dibatasi.
  const out: PixelBuffer = { data: new Uint8ClampedArray(data), width, height };
  const outData = out.data;
  for (let y = 0; y < height; y++) {
    const gyF = (y / Math.max(1, height - 1)) * (gridH - 1);
    const gy0 = Math.floor(gyF);
    const gy1 = Math.min(gridH - 1, gy0 + 1);
    const fy = gyF - gy0;
    for (let x = 0; x < width; x++) {
      const gxF = (x / Math.max(1, width - 1)) * (gridW - 1);
      const gx0 = Math.floor(gxF);
      const gx1 = Math.min(gridW - 1, gx0 + 1);
      const fx = gxF - gx0;
      const idx = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top =
          blurred[(gy0 * gridW + gx0) * 3 + k] +
          (blurred[(gy0 * gridW + gx1) * 3 + k] - blurred[(gy0 * gridW + gx0) * 3 + k]) * fx;
        const bottom =
          blurred[(gy1 * gridW + gx0) * 3 + k] +
          (blurred[(gy1 * gridW + gx1) * 3 + k] - blurred[(gy1 * gridW + gx0) * 3 + k]) * fx;
        const illum = Math.max(8, top + (bottom - top) * fy);
        let factor = Math.pow(meanIllum[k] / illum, strength);
        factor = Math.min(1.8, Math.max(0.6, factor));
        outData[idx + k] = clampByte(data[idx + k] * factor);
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Auto-levels                                                         */
/* ------------------------------------------------------------------ */

function percentileFromHistogram(hist: Uint32Array, total: number, pct: number): number {
  const target = (total * pct) / 100;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= target) return v;
  }
  return 255;
}

/**
 * Regangkan histogram per kanal ke rentang penuh berdasarkan persentil
 * `lowPct`–`highPct` (default 1–99). Kanal yang hampir datar (rentang
 * < 16) tidak diregangkan agar noise tidak terangkat.
 */
export function autoLevels(
  buf: PixelBuffer,
  lowPct = 1,
  highPct = 99
): PixelBuffer {
  const { data, width, height } = buf;
  const total = width * height;
  const hists: Uint32Array[] = [
    new Uint32Array(256),
    new Uint32Array(256),
    new Uint32Array(256),
  ];
  for (let i = 0; i < data.length; i += 4) {
    hists[0][data[i]]++;
    hists[1][data[i + 1]]++;
    hists[2][data[i + 2]]++;
  }
  const luts: Uint8Array[] = [];
  for (let k = 0; k < 3; k++) {
    const lo = percentileFromHistogram(hists[k], total, lowPct);
    const hi = percentileFromHistogram(hists[k], total, highPct);
    const lut = new Uint8Array(256);
    if (hi - lo < 16) {
      for (let v = 0; v < 256; v++) lut[v] = v;
    } else {
      for (let v = 0; v < 256; v++) {
        lut[v] = clampByte(((v - lo) * 255) / (hi - lo));
      }
    }
    luts.push(lut);
  }
  const out: PixelBuffer = { data: new Uint8ClampedArray(data), width, height };
  const outData = out.data;
  for (let i = 0; i < outData.length; i += 4) {
    outData[i] = luts[0][outData[i]];
    outData[i + 1] = luts[1][outData[i + 1]];
    outData[i + 2] = luts[2][outData[i + 2]];
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Unsharp mask (box blur separable)                                   */
/* ------------------------------------------------------------------ */

function boxBlurChannel(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  channel: number,
  radius: number
): Float32Array {
  const tmp = new Float32Array(width * height);
  const out = new Float32Array(width * height);
  const diameter = radius * 2 + 1;
  // Horizontal.
  for (let y = 0; y < height; y++) {
    let acc = 0;
    for (let x = -radius; x <= radius; x++) {
      const sx = Math.min(width - 1, Math.max(0, x));
      acc += src[(y * width + sx) * 4 + channel];
    }
    for (let x = 0; x < width; x++) {
      tmp[y * width + x] = acc / diameter;
      const removeX = Math.min(width - 1, Math.max(0, x - radius));
      const addX = Math.min(width - 1, Math.max(0, x + radius + 1));
      acc += src[(y * width + addX) * 4 + channel] - src[(y * width + removeX) * 4 + channel];
    }
  }
  // Vertikal.
  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let y = -radius; y <= radius; y++) {
      const sy = Math.min(height - 1, Math.max(0, y));
      acc += tmp[sy * width + x];
    }
    for (let y = 0; y < height; y++) {
      out[y * width + x] = acc / diameter;
      const removeY = Math.min(height - 1, Math.max(0, y - radius));
      const addY = Math.min(height - 1, Math.max(0, y + radius + 1));
      acc += tmp[addY * width + x] - tmp[removeY * width + x];
    }
  }
  return out;
}

/** Penajaman ringan: tambah selisih terhadap versi blur-nya. */
export function unsharpMask(
  buf: PixelBuffer,
  radius = 2,
  amount = 0.6
): PixelBuffer {
  const { data, width, height } = buf;
  const out: PixelBuffer = { data: new Uint8ClampedArray(data), width, height };
  const outData = out.data;
  for (let k = 0; k < 3; k++) {
    const blurred = boxBlurChannel(data, width, height, k, radius);
    for (let p = 0; p < width * height; p++) {
      const idx = p * 4 + k;
      outData[idx] = clampByte(data[idx] + amount * (data[idx] - blurred[p]));
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Orientasi EXIF (foto HP sering tersimpan terotasi)                 */
/* ------------------------------------------------------------------ */

/**
 * Baca nilai orientasi EXIF (tag 0x0112) dari berkas JPEG.
 * Mengembalikan 1 (normal) bila bukan JPEG, tidak ada EXIF, atau data rusak.
 * Murni — bisa diuji tanpa DOM.
 */
export function readExifOrientation(input: ArrayBuffer | Uint8Array): number {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return 1;
    const marker = bytes[offset + 1];
    // Marker tanpa panjang: SOI, RST, TEM, EOI.
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length + 2) return 1;
    if (marker === 0xe1) {
      const app1Start = offset + 4;
      // "Exif\0\0"
      if (
        app1Start + 6 <= bytes.length &&
        bytes[app1Start] === 0x45 &&
        bytes[app1Start + 1] === 0x78 &&
        bytes[app1Start + 2] === 0x69 &&
        bytes[app1Start + 3] === 0x66
      ) {
        return readOrientationFromTiff(bytes, app1Start + 6);
      }
      return 1;
    }
    offset += 2 + segmentLength;
  }
  return 1;
}

function readOrientationFromTiff(bytes: Uint8Array, tiffStart: number): number {
  if (tiffStart + 8 > bytes.length) return 1;
  const littleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const bigEndian = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d;
  if (!littleEndian && !bigEndian) return 1;
  const read16 = (at: number): number =>
    littleEndian
      ? bytes[at] | (bytes[at + 1] << 8)
      : (bytes[at] << 8) | bytes[at + 1];
  const read32 = (at: number): number =>
    littleEndian
      ? bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)
      : (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
  if (read16(tiffStart + 2) !== 42) return 1;
  const ifdOffset = read32(tiffStart + 4);
  const ifdStart = tiffStart + ifdOffset;
  if (ifdStart + 2 > bytes.length) return 1;
  const entries = read16(ifdStart);
  for (let i = 0; i < entries; i++) {
    const entry = ifdStart + 2 + i * 12;
    if (entry + 12 > bytes.length) return 1;
    const tag = read16(entry);
    if (tag !== 0x0112) continue;
    const type = read16(entry + 2);
    const count = read32(entry + 4);
    if (type !== 3 || count < 1) return 1;
    return read16(entry + 8);
  }
  return 1;
}

/** Dimensi setelah orientasi diterapkan (5–8 menukar lebar/tinggi). */
export function orientedDimensions(
  width: number,
  height: number,
  orientation: number
): { width: number; height: number } {
  if (orientation >= 5 && orientation <= 8) return { width: height, height: width };
  return { width, height };
}

/**
 * Terapkan orientasi EXIF ke buffer piksel (pemetaan invers per piksel).
 * 1 normal, 2 cerminkan horizontal, 3 putar 180, 4 cerminkan vertikal,
 * 5 transpose, 6 putar 90 searah jarum jam, 7 transverse,
 * 8 putar 90 berlawanan jarum jam.
 */
export function orientPixelBuffer(buf: PixelBuffer, orientation: number): PixelBuffer {
  const { data, width, height } = buf;
  if (orientation < 2 || orientation > 8) {
    return { data: new Uint8ClampedArray(data), width, height };
  }
  const { width: outW, height: outH } = orientedDimensions(width, height, orientation);
  const out = createPixelBuffer(outW, outH);
  const outData = out.data;
  const srcAt = (sx: number, sy: number): number => (sy * width + sx) * 4;
  for (let dy = 0; dy < outH; dy++) {
    for (let dx = 0; dx < outW; dx++) {
      let sx = dx;
      let sy = dy;
      switch (orientation) {
        case 2:
          sx = width - 1 - dx;
          break;
        case 3:
          sx = width - 1 - dx;
          sy = height - 1 - dy;
          break;
        case 4:
          sy = height - 1 - dy;
          break;
        case 5:
          sx = dy;
          sy = dx;
          break;
        case 6:
          sx = dy;
          sy = height - 1 - dx;
          break;
        case 7:
          sx = width - 1 - dy;
          sy = height - 1 - dx;
          break;
        case 8:
          sx = width - 1 - dy;
          sy = dx;
          break;
        default:
          break;
      }
      const s = srcAt(sx, sy);
      const d = (dy * outW + dx) * 4;
      outData[d] = data[s];
      outData[d + 1] = data[s + 1];
      outData[d + 2] = data[s + 2];
      outData[d + 3] = data[s + 3];
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Rasio aspek tujuan                                                  */
/* ------------------------------------------------------------------ */

/** Rasio aspek keluaran Mode Scan. "edges" mengikuti bentuk quad pengguna. */
export type ScanAspect = "3:4" | "2:3" | "edges";

/**
 * Tentukan ukuran keluaran dari aspek terpilih dan quad.
 * 3:4 -> 1200×1600, 2:3 -> 1200×1800, "edges" -> proporsi rata-rata sisi
 * quad, sisi terpanjang 1600.
 */
export function resolveScanOutputSize(
  aspect: ScanAspect,
  quad: ScanQuad
): { width: number; height: number } {
  if (aspect === "3:4") return { width: SCAN_OUTPUT_WIDTH, height: SCAN_OUTPUT_HEIGHT };
  if (aspect === "2:3") return { width: 1200, height: 1800 };
  const edgeLen = (a: ScanPoint, b: ScanPoint): number =>
    Math.hypot(b.x - a.x, b.y - a.y);
  const avgW = (edgeLen(quad[0], quad[1]) + edgeLen(quad[3], quad[2])) / 2;
  const avgH = (edgeLen(quad[1], quad[2]) + edgeLen(quad[0], quad[3])) / 2;
  const longest = Math.max(avgW, avgH, 1);
  const scale = 1600 / longest;
  const width = Math.max(200, Math.min(2000, Math.round(avgW * scale)));
  const height = Math.max(200, Math.min(2000, Math.round(avgH * scale)));
  return { width: width % 2 === 0 ? width : width + 1, height: height % 2 === 0 ? height : height + 1 };
}

/* ------------------------------------------------------------------ */
/* Validasi & quad bawaan                                              */
/* ------------------------------------------------------------------ */

/** Quad bawaan: persegi dengan inset dari tiap tepi (fraksi dari ukuran). */
export function defaultScanQuad(width: number, height: number, inset = 0.06): ScanQuad {
  const ix = width * inset;
  const iy = height * inset;
  return [
    { x: ix, y: iy },
    { x: width - ix, y: iy },
    { x: width - ix, y: height - iy },
    { x: ix, y: height - iy },
  ];
}

/** Jepit tiap titik ke dalam batas citra. */
export function clampQuadToBounds(quad: ScanQuad, width: number, height: number): ScanQuad {
  return quad.map((p) => ({
    x: Math.min(width - 1, Math.max(0, p.x)),
    y: Math.min(height - 1, Math.max(0, p.y)),
  })) as ScanQuad;
}

/**
 * Periksa quad layak di-warp: 4 titik berbeda, luas cukup, tidak ada sisi
 * yang terlalu pendek. Mengembalikan pesan kesalahan (Indonesia) atau null.
 */
export function validateQuad(quad: ScanQuad, width: number, height: number): string | null {
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 20) {
      return "Sudut-sudut sampul terlalu berdekatan. Geser tiap sudut ke ujung sampul.";
    }
  }
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    area2 += a.x * b.y - b.x * a.y;
  }
  const area = Math.abs(area2) / 2;
  if (area < width * height * 0.01) {
    return "Area sampul yang ditandai terlalu kecil. Tandai keempat sudut sampul.";
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Pipeline penuh                                                      */
/* ------------------------------------------------------------------ */

export interface ScanProcessOptions {
  outputWidth?: number;
  outputHeight?: number;
  onProgress?: ScanProgressCallback;
}

/**
 * Jalankan seluruh pipeline Mode Scan: warp -> ratakan cahaya ->
 * auto-levels -> tajamkan. `onProgress` dipanggil dengan fase dan
 * fraksi keseluruhan (0..1) agar UI bisa menampilkan progres.
 */
export async function processScannedCover(
  src: PixelBuffer,
  quad: ScanQuad,
  options: ScanProcessOptions = {}
): Promise<PixelBuffer | null> {
  const outputWidth = options.outputWidth ?? SCAN_OUTPUT_WIDTH;
  const outputHeight = options.outputHeight ?? SCAN_OUTPUT_HEIGHT;
  const onProgress = options.onProgress;
  const report = (phase: WarpProgress["phase"], fraction: number): void => {
    onProgress?.({ phase, fraction });
  };

  const warped = await warpPerspective(src, quad, outputWidth, outputHeight, (f) => {
    report("warp", f * 0.6);
  });
  if (!warped) return null;
  await yieldToUi();
  report("flatten", 0.62);
  const flattened = flattenIllumination(warped);
  await yieldToUi();
  report("levels", 0.78);
  const leveled = autoLevels(flattened);
  await yieldToUi();
  report("sharpen", 0.86);
  const sharpened = unsharpMask(leveled);
  report("done", 1);
  return sharpened;
}

/* ------------------------------------------------------------------ */
/* Helper DOM (tidak dipakai tes unit)                                 */
/* ------------------------------------------------------------------ */

/**
 * Muat berkas gambar menjadi PixelBuffer, dengan sisi terpanjang
 * diturunkan ke `maxSide` agar hemat memori di HP. Mengembalikan juga
 * object URL untuk pratinjau (pemanggil wajib `URL.revokeObjectURL`) dan
 * `displayDataUrl` (JPEG dari kanvas yang sudah diturunkan — aman dipakai
 * sebagai <img> tanpa mendekode foto full-res).
 */
export async function loadImageFileToBuffer(
  file: File,
  maxSide: number = SCAN_MAX_SOURCE_SIDE
): Promise<{
  buffer: PixelBuffer;
  displayUrl: string;
  displayDataUrl: string;
  width: number;
  height: number;
}> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Berkas yang dipilih bukan gambar (JPG, PNG, atau WebP).");
  }
  if (file.size > SCAN_MAX_FILE_BYTES) {
    throw new Error("Ukuran berkas gambar maksimal 10 MB.");
  }
  const displayUrl = URL.createObjectURL(file);
  try {
    // Koreksi orientasi EXIF dulu: foto HP sering tersimpan terotasi.
    let orientation = 1;
    if (file.type === "image/jpeg") {
      try {
        orientation = readExifOrientation(await file.arrayBuffer());
      } catch {
        orientation = 1;
      }
    }
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gambar tidak dapat dibaca oleh peramban."));
      el.src = displayUrl;
    });
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (naturalWidth <= 1 || naturalHeight <= 1) {
      throw new Error("Resolusi gambar terlalu kecil atau kosong.");
    }
    const oriented = orientedDimensions(naturalWidth, naturalHeight, orientation);
    const scale =
      Math.max(oriented.width, oriented.height) > maxSide
        ? maxSide / Math.max(oriented.width, oriented.height)
        : 1;
    const width = Math.max(1, Math.round(oriented.width * scale));
    const height = Math.max(1, Math.round(oriented.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      throw new Error("Kanvas peramban tidak tersedia untuk memproses sampul.");
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    // Gambar dalam ruang natural, lalu transformasi orientasi, lalu skala
    // ke ukuran keluaran (transformasi kanvas berangkai kanan-ke-kiri).
    ctx.save();
    ctx.scale(width / oriented.width, height / oriented.height);
    switch (orientation) {
      case 2:
        ctx.translate(naturalWidth, 0);
        ctx.scale(-1, 1);
        break;
      case 3:
        ctx.translate(naturalWidth, naturalHeight);
        ctx.rotate(Math.PI);
        break;
      case 4:
        ctx.translate(0, naturalHeight);
        ctx.scale(1, -1);
        break;
      case 5:
        ctx.rotate(Math.PI / 2);
        ctx.scale(1, -1);
        break;
      case 6:
        ctx.rotate(Math.PI / 2);
        ctx.translate(0, -naturalHeight);
        break;
      case 7:
        ctx.rotate(Math.PI / 2);
        ctx.translate(naturalWidth, -naturalHeight);
        ctx.scale(-1, 1);
        break;
      case 8:
        ctx.rotate(-Math.PI / 2);
        ctx.translate(-naturalWidth, 0);
        break;
      default:
        break;
    }
    ctx.drawImage(img, 0, 0);
    ctx.restore();
    const imageData = ctx.getImageData(0, 0, width, height);
    const displayDataUrl = canvas.toDataURL("image/jpeg", 0.85);
    return {
      buffer: { data: imageData.data, width, height },
      displayUrl,
      displayDataUrl,
      width,
      height,
    };
  } catch (err) {
    URL.revokeObjectURL(displayUrl);
    throw err;
  }
}

/** Encode PixelBuffer menjadi dataUrl (WebP bila didukung, kalau tidak JPEG). */
export function pixelBufferToDataUrl(
  buf: PixelBuffer,
  quality: number = SCAN_OUTPUT_QUALITY
): string {
  const canvas = document.createElement("canvas");
  canvas.width = buf.width;
  canvas.height = buf.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Kanvas peramban tidak tersedia untuk menyimpan sampul.");
  }
  const imageData = new ImageData(
    new Uint8ClampedArray(buf.data),
    buf.width,
    buf.height
  );
  ctx.putImageData(imageData, 0, 0);
  let dataUrl = canvas.toDataURL("image/webp", quality);
  if (!dataUrl.startsWith("data:image/webp")) {
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  return dataUrl;
}
