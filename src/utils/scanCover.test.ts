import test from "node:test";
import assert from "node:assert/strict";
import {
  applyHomography,
  autoLevels,
  computeHomography,
  createPixelBuffer,
  defaultScanQuad,
  flattenIllumination,
  invertHomography3x3,
  orientPixelBuffer,
  readExifOrientation,
  resolveScanOutputSize,
  sampleBilinear,
  solveLinearSystem,
  unsharpMask,
  validateQuad,
  warpPerspective,
  type PixelBuffer,
  type ScanQuad,
} from "./scanCover";

function approx(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

test("solveLinearSystem menyelesaikan sistem 2x2", () => {
  const x = solveLinearSystem(
    [
      [2, 1],
      [1, 3],
    ],
    [5, 10]
  );
  assert.ok(x !== null);
  assert.ok(approx(x[0], 1));
  assert.ok(approx(x[1], 3));
});

test("solveLinearSystem mengembalikan null untuk matriks singular", () => {
  const x = solveLinearSystem(
    [
      [1, 2],
      [2, 4],
    ],
    [3, 6]
  );
  assert.equal(x, null);
});

test("computeHomography: persegi ke persegi yang sama menghasilkan identitas", () => {
  const quad: ScanQuad = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 80 },
    { x: 0, y: 80 },
  ];
  const h = computeHomography(quad, quad);
  assert.ok(h !== null);
  assert.ok(approx(h[0], 1));
  assert.ok(approx(h[4], 1));
  assert.ok(approx(h[8], 1));
  assert.ok(approx(h[1], 0));
  assert.ok(approx(h[2], 0));
  assert.ok(approx(h[3], 0));
  assert.ok(approx(h[5], 0));
  assert.ok(approx(h[6], 0));
  assert.ok(approx(h[7], 0));
});

test("computeHomography memetakan tiap sudut sumber ke sudut tujuan", () => {
  const src: ScanQuad = [
    { x: 10, y: 20 },
    { x: 90, y: 30 },
    { x: 80, y: 95 },
    { x: 15, y: 85 },
  ];
  const dst: ScanQuad = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 160 },
    { x: 0, y: 160 },
  ];
  const h = computeHomography(src, dst);
  assert.ok(h !== null);
  for (let i = 0; i < 4; i++) {
    const p = applyHomography(h, src[i].x, src[i].y);
    assert.ok(approx(p.x, dst[i].x, 1e-4), `sudut ${i} x: ${p.x} vs ${dst[i].x}`);
    assert.ok(approx(p.y, dst[i].y, 1e-4), `sudut ${i} y: ${p.y} vs ${dst[i].y}`);
  }
});

test("homografi dan inversnya saling membatalkan (round-trip)", () => {
  const src: ScanQuad = [
    { x: 20, y: 10 },
    { x: 180, y: 40 },
    { x: 160, y: 190 },
    { x: 30, y: 170 },
  ];
  const dst: ScanQuad = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 160 },
    { x: 0, y: 160 },
  ];
  const h = computeHomography(src, dst);
  assert.ok(h !== null);
  const hInv = invertHomography3x3(h);
  assert.ok(hInv !== null);
  for (const [x, y] of [
    [50, 50],
    [100, 80],
    [120, 120],
    [70, 150],
  ]) {
    const mid = applyHomography(h, x, y);
    const back = applyHomography(hInv, mid.x, mid.y);
    assert.ok(approx(back.x, x, 1e-4), `x: ${back.x} vs ${x}`);
    assert.ok(approx(back.y, y, 1e-4), `y: ${back.y} vs ${y}`);
  }
});

test("computeHomography mengembalikan null untuk titik degenerat", () => {
  const degenerate: ScanQuad = [
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 100, y: 0 },
    { x: 0, y: 80 },
  ];
  assert.equal(computeHomography(degenerate, degenerate), null);
});

test("sampleBilinear menginterpolasi pola 2x2", () => {
  const buf: PixelBuffer = {
    data: new Uint8ClampedArray([
      0, 0, 0, 255, 100, 0, 0, 255,
      0, 100, 0, 255, 100, 100, 0, 255,
    ]),
    width: 2,
    height: 2,
  };
  const [r, g] = sampleBilinear(buf, 0.5, 0.5);
  assert.ok(approx(r, 50, 1));
  assert.ok(approx(g, 50, 1));
  const [r0] = sampleBilinear(buf, 0, 0);
  assert.equal(r0, 0);
  // Di luar batas: putih.
  const [rOut] = sampleBilinear(buf, -5, -5);
  assert.equal(rOut, 255);
});

test("autoLevels meregangkan histogram sempit ke rentang penuh", () => {
  const width = 100;
  const height = 10;
  const buf = createPixelBuffer(width, height);
  // Isi gradien 50..200 pada kanal merah.
  for (let p = 0; p < width * height; p++) {
    const v = 50 + Math.floor((150 * p) / (width * height - 1));
    buf.data[p * 4] = v;
    buf.data[p * 4 + 1] = 128;
    buf.data[p * 4 + 2] = 128;
  }
  const out = autoLevels(buf, 1, 99);
  let min = 255;
  let max = 0;
  for (let p = 0; p < width * height; p++) {
    min = Math.min(min, out.data[p * 4]);
    max = Math.max(max, out.data[p * 4]);
  }
  assert.ok(min <= 5, `min ${min} seharusnya mendekati 0`);
  assert.ok(max >= 250, `max ${max} seharusnya mendekati 255`);
  // Kanal yang datar tidak berubah.
  assert.equal(out.data[1], 128);
});

test("autoLevels tidak mengubah citra yang sudah penuh rentangnya", () => {
  const buf = createPixelBuffer(10, 10);
  for (let p = 0; p < 100; p++) {
    buf.data[p * 4] = p % 2 === 0 ? 0 : 255;
  }
  const out = autoLevels(buf, 1, 99);
  assert.equal(out.data[0], 0);
  assert.equal(out.data[4], 255);
});

test("flattenIllumination meratakan gradien pencahayaan", () => {
  const width = 64;
  const height = 64;
  const buf = createPixelBuffer(width, height);
  // Konten seragam 128, pencahayaan miring: kiri 0.5x, kanan 1.5x.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const light = 0.5 + (x / (width - 1)) * 1.0;
      const v = Math.round(128 * light);
      const idx = (y * width + x) * 4;
      buf.data[idx] = v;
      buf.data[idx + 1] = v;
      buf.data[idx + 2] = v;
    }
  }
  const mean = (x0: number, x1: number, data: Uint8ClampedArray): number => {
    let sum = 0;
    let n = 0;
    for (let y = 0; y < height; y++) {
      for (let x = x0; x < x1; x++) {
        sum += data[(y * width + x) * 4];
        n++;
      }
    }
    return sum / n;
  };
  const beforeLeft = mean(0, 8, buf.data);
  const beforeRight = mean(56, 64, buf.data);
  const out = flattenIllumination(buf);
  const afterLeft = mean(0, 8, out.data);
  const afterRight = mean(56, 64, out.data);
  assert.ok(
    Math.abs(afterLeft - afterRight) < Math.abs(beforeLeft - beforeRight),
    `selisih kiri-kanan harus mengecil: ${beforeLeft.toFixed(1)} vs ${beforeRight.toFixed(1)} -> ${afterLeft.toFixed(1)} vs ${afterRight.toFixed(1)}`
  );
});

test("unsharpMask mempertajam tepi", () => {
  const width = 20;
  const height = 4;
  const buf = createPixelBuffer(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = x < 10 ? 60 : 200;
      const idx = (y * width + x) * 4;
      buf.data[idx] = v;
      buf.data[idx + 1] = v;
      buf.data[idx + 2] = v;
    }
  }
  const out = unsharpMask(buf, 2, 0.6);
  // Sisi gelap tepat sebelum tepi menjadi lebih gelap, sisi terang lebih terang.
  assert.ok(out.data[(1 * width + 9) * 4] < 60, "tepi gelap dipertajam");
  assert.ok(out.data[(1 * width + 10) * 4] > 200, "tepi terang dipertajam");
});

test("warpPerspective dengan quad identitas mengembalikan citra yang sama", async () => {
  const buf = createPixelBuffer(8, 6);
  for (let p = 0; p < 48; p++) {
    buf.data[p * 4] = (p * 5) % 256;
    buf.data[p * 4 + 1] = (p * 3) % 256;
    buf.data[p * 4 + 2] = 128;
  }
  const quad: ScanQuad = [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 6 },
    { x: 0, y: 6 },
  ];
  const out = await warpPerspective(buf, quad, 8, 6);
  assert.ok(out !== null);
  for (let i = 0; i < buf.data.length; i++) {
    assert.ok(Math.abs(out.data[i] - buf.data[i]) <= 2, `piksel ${i}: ${out.data[i]} vs ${buf.data[i]}`);
  }
});

test("warpPerspective mengembalikan null untuk quad degenerat", async () => {
  const buf = createPixelBuffer(8, 6);
  const degenerate: ScanQuad = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 8, y: 0 },
    { x: 0, y: 6 },
  ];
  const out = await warpPerspective(buf, degenerate, 8, 6);
  assert.equal(out, null);
});

test("defaultScanQuad memberi inset yang benar", () => {
  const quad = defaultScanQuad(1000, 1500, 0.06);
  assert.deepEqual(quad[0], { x: 60, y: 90 });
  assert.deepEqual(quad[2], { x: 940, y: 1410 });
});

test("validateQuad menolak quad yang terlalu kecil atau berhimpit", () => {
  const tiny: ScanQuad = [
    { x: 10, y: 10 },
    { x: 12, y: 10 },
    { x: 12, y: 12 },
    { x: 10, y: 12 },
  ];
  assert.ok(validateQuad(tiny, 1000, 1500) !== null);
  const ok = defaultScanQuad(1000, 1500);
  assert.equal(validateQuad(ok, 1000, 1500), null);
});

/** Bangun JPEG minimal dengan segmen APP1/EXIF berisi tag orientasi. */
function buildJpegWithOrientation(orientation: number, littleEndian: boolean): Uint8Array {
  const bytes: number[] = [0xff, 0xd8];
  // Segmen APP1: panjang mencakup 2 byte panjang itu sendiri.
  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
  const tiff: number[] = [];
  const push16 = (v: number): void => {
    if (littleEndian) tiff.push(v & 0xff, (v >> 8) & 0xff);
    else tiff.push((v >> 8) & 0xff, v & 0xff);
  };
  const push32 = (v: number): void => {
    if (littleEndian) {
      tiff.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff);
    } else {
      tiff.push((v >> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
    }
  };
  tiff.push(...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]));
  push16(42);
  push32(8);
  push16(1); // 1 entri IFD
  push16(0x0112); // tag orientasi
  push16(3); // tipe SHORT
  push32(1); // count
  push16(orientation);
  push16(0); // padding nilai
  push32(0); // offset IFD berikutnya
  const segmentLength = 2 + exifHeader.length + tiff.length;
  bytes.push(0xff, 0xe1, (segmentLength >> 8) & 0xff, segmentLength & 0xff);
  bytes.push(...exifHeader, ...tiff);
  bytes.push(0xff, 0xd9); // EOI
  return new Uint8Array(bytes);
}

test("readExifOrientation membaca orientasi JPEG little-endian", () => {
  assert.equal(readExifOrientation(buildJpegWithOrientation(6, true)), 6);
  assert.equal(readExifOrientation(buildJpegWithOrientation(1, true)), 1);
  assert.equal(readExifOrientation(buildJpegWithOrientation(8, true)), 8);
});

test("readExifOrientation membaca orientasi JPEG big-endian", () => {
  assert.equal(readExifOrientation(buildJpegWithOrientation(3, false)), 3);
});

test("readExifOrientation mengembalikan 1 untuk non-JPEG dan JPEG tanpa EXIF", () => {
  assert.equal(readExifOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 1); // PNG
  assert.equal(readExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), 1); // JPEG kosong
  assert.equal(readExifOrientation(new Uint8Array([])), 1);
  assert.equal(readExifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])), 1);
});

/** Buffer 2×3 dengan tiap piksel bernilai unik pada kanal merah. */
function labeledBuffer(): PixelBuffer {
  const buf = createPixelBuffer(2, 3);
  const labels = [10, 20, 30, 40, 50, 60]; // (0,0) (1,0) (0,1) (1,1) (0,2) (1,2)
  for (let p = 0; p < 6; p++) {
    buf.data[p * 4] = labels[p];
    buf.data[p * 4 + 1] = 0;
    buf.data[p * 4 + 2] = 0;
  }
  return buf;
}

function redGrid(buf: PixelBuffer): number[][] {
  const rows: number[][] = [];
  for (let y = 0; y < buf.height; y++) {
    const row: number[] = [];
    for (let x = 0; x < buf.width; x++) {
      row.push(buf.data[(y * buf.width + x) * 4]);
    }
    rows.push(row);
  }
  return rows;
}

test("orientPixelBuffer: orientasi 1 tidak mengubah apa pun", () => {
  const out = orientPixelBuffer(labeledBuffer(), 1);
  assert.deepEqual(redGrid(out), [
    [10, 20],
    [30, 40],
    [50, 60],
  ]);
});

test("orientPixelBuffer: orientasi 3 memutar 180 derajat", () => {
  const out = orientPixelBuffer(labeledBuffer(), 3);
  assert.deepEqual(redGrid(out), [
    [60, 50],
    [40, 30],
    [20, 10],
  ]);
});

test("orientPixelBuffer: orientasi 6 memutar 90 searah jarum jam", () => {
  const out = orientPixelBuffer(labeledBuffer(), 6);
  assert.equal(out.width, 3);
  assert.equal(out.height, 2);
  assert.deepEqual(redGrid(out), [
    [50, 30, 10],
    [60, 40, 20],
  ]);
});

test("orientPixelBuffer: orientasi 8 memutar 90 berlawanan jarum jam", () => {
  const out = orientPixelBuffer(labeledBuffer(), 8);
  assert.equal(out.width, 3);
  assert.equal(out.height, 2);
  assert.deepEqual(redGrid(out), [
    [20, 40, 60],
    [10, 30, 50],
  ]);
});

test("orientPixelBuffer: orientasi 2 mencerminkan horizontal", () => {
  const out = orientPixelBuffer(labeledBuffer(), 2);
  assert.deepEqual(redGrid(out), [
    [20, 10],
    [40, 30],
    [60, 50],
  ]);
});

test("orientPixelBuffer: orientasi 5 transpose menukar lebar-tinggi", () => {
  const out = orientPixelBuffer(labeledBuffer(), 5);
  assert.equal(out.width, 3);
  assert.equal(out.height, 2);
  assert.deepEqual(redGrid(out), [
    [10, 30, 50],
    [20, 40, 60],
  ]);
});

test("resolveScanOutputSize: 3:4 dan 2:3 tetap", () => {
  const quad = defaultScanQuad(1000, 1500);
  assert.deepEqual(resolveScanOutputSize("3:4", quad), { width: 1200, height: 1600 });
  assert.deepEqual(resolveScanOutputSize("2:3", quad), { width: 1200, height: 1800 });
});

test("resolveScanOutputSize: edges mengikuti proporsi quad", () => {
  const quad: ScanQuad = [
    { x: 100, y: 100 },
    { x: 900, y: 100 },
    { x: 900, y: 500 },
    { x: 100, y: 500 },
  ];
  const { width, height } = resolveScanOutputSize("edges", quad);
  assert.equal(width, 1600);
  assert.equal(height, 800);
});
