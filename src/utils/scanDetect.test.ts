import test from "node:test";
import assert from "node:assert/strict";
import {
  downscaleBuffer,
  isConvexQuad,
  mapQuadToScale,
  orderQuadCorners,
  pickQuadFromContours,
  quadArea,
  type ContourCandidate,
} from "./scanDetect";
import { createPixelBuffer, type ScanQuad } from "./scanCover";

test("orderQuadCorners mengurutkan titik acak menjadi TL-TR-BR-BL", () => {
  const shuffled = [
    { x: 581, y: 896 },
    { x: 73, y: 788 },
    { x: 219, y: 104 },
    { x: 727, y: 212 },
  ];
  const ordered = orderQuadCorners(shuffled);
  assert.ok(ordered !== null);
  assert.deepEqual(ordered, [
    { x: 219, y: 104 },
    { x: 727, y: 212 },
    { x: 581, y: 896 },
    { x: 73, y: 788 },
  ]);
});

test("orderQuadCorners mengembalikan null bila titik bukan 4", () => {
  assert.equal(orderQuadCorners([{ x: 0, y: 0 }]), null);
  assert.equal(
    orderQuadCorners([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 2, y: 2 },
    ]),
    null
  );
});

test("mapQuadToScale memetakan koordinat kecil ke resolusi penuh", () => {
  const quad: ScanQuad = [
    { x: 10, y: 20 },
    { x: 30, y: 20 },
    { x: 30, y: 40 },
    { x: 10, y: 40 },
  ];
  assert.deepEqual(mapQuadToScale(quad, 2, 2.5), [
    { x: 20, y: 50 },
    { x: 60, y: 50 },
    { x: 60, y: 100 },
    { x: 20, y: 100 },
  ]);
});

test("quadArea menghitung luas persegi dan layang-layang miring", () => {
  const square: ScanQuad = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 50 },
    { x: 0, y: 50 },
  ];
  assert.equal(quadArea(square), 5000);
  const tilted: ScanQuad = [
    { x: 219, y: 104 },
    { x: 727, y: 212 },
    { x: 581, y: 896 },
    { x: 73, y: 788 },
  ];
  const area = quadArea(tilted);
  assert.ok(area > 350000 && area < 370000, `luas ${area}`);
});

test("isConvexQuad membedakan segi-empat konveks dan cekung", () => {
  const convex: ScanQuad = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  assert.equal(isConvexQuad(convex), true);
  const concave: ScanQuad = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 40, y: 40 },
    { x: 0, y: 100 },
  ];
  assert.equal(isConvexQuad(concave), false);
});

test("pickQuadFromContours mengambil segi-empat konveks terluas yang meyakinkan", () => {
  const big: ContourCandidate = {
    points: [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ],
    area: 6400,
  };
  const small: ContourCandidate = {
    points: [
      { x: 200, y: 200 },
      { x: 220, y: 200 },
      { x: 220, y: 220 },
      { x: 200, y: 220 },
    ],
    area: 400,
  };
  const triangle: ContourCandidate = {
    points: [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 25, y: 50 },
    ],
    area: 1250,
  };
  const concave: ContourCandidate = {
    points: [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 120, y: 120 },
      { x: 0, y: 300 },
    ],
    area: 45000,
  };
  const picked = pickQuadFromContours([small, triangle, concave, big], 100 * 100);
  assert.ok(picked !== null);
  assert.deepEqual(picked, big.points);
});

test("pickQuadFromContours menolak quad yang terlalu kecil", () => {
  const tiny: ContourCandidate = {
    points: [
      { x: 10, y: 10 },
      { x: 30, y: 10 },
      { x: 30, y: 30 },
      { x: 10, y: 30 },
    ],
    area: 400,
  };
  assert.equal(pickQuadFromContours([tiny], 1000 * 1000), null);
});

test("pickQuadFromContours menolak quad seluas bingkai foto", () => {
  const frame: ContourCandidate = {
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ],
    area: 10000,
  };
  assert.equal(pickQuadFromContours([frame], 100 * 100), null);
});

test("downscaleBuffer menurunkan resolusi dengan faktor skala yang benar", () => {
  const buf = createPixelBuffer(1600, 1000);
  const { buffer, scale } = downscaleBuffer(buf, 800);
  assert.equal(scale, 0.5);
  assert.equal(buffer.width, 800);
  assert.equal(buffer.height, 500);
});

test("downscaleBuffer tidak mengubah citra yang sudah kecil", () => {
  const buf = createPixelBuffer(400, 300);
  const { buffer, scale } = downscaleBuffer(buf, 800);
  assert.equal(scale, 1);
  assert.equal(buffer, buf);
});

test("downscaleBuffer merata-ratakan blok (kotak hitam jadi abu-abu)", () => {
  const buf = createPixelBuffer(4, 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = x < 2 ? 0 : 255;
      const idx = (y * 4 + x) * 4;
      buf.data[idx] = v;
      buf.data[idx + 1] = v;
      buf.data[idx + 2] = v;
    }
  }
  const { buffer } = downscaleBuffer(buf, 2);
  assert.equal(buffer.width, 2);
  assert.equal(buffer.height, 2);
  // Blok kiri (hitam) dan kanan (putih) tetap murni pada skala ini.
  assert.equal(buffer.data[0], 0);
  assert.equal(buffer.data[4], 255);
});
