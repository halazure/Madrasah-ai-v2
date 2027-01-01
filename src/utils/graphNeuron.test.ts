import test from "node:test";
import assert from "node:assert/strict";
import {
  axonCurveSign,
  axonGeometry,
  dendritePaths,
  dendriteReach,
  hashSeed,
  nodeRadiusForDegree,
  pulseDuration,
  seededRandom,
} from "./graphNeuron";

test("hashSeed dan seededRandom deterministik", () => {
  assert.equal(hashSeed("buku-1"), hashSeed("buku-1"));
  assert.notEqual(hashSeed("buku-1"), hashSeed("buku-2"));
  const a = seededRandom(42);
  const b = seededRandom(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

test("radius soma naik menurut derajat dan dibatasi", () => {
  assert.ok(nodeRadiusForDegree("note", 0) < nodeRadiusForDegree("note", 4));
  assert.ok(nodeRadiusForDegree("note", 4) < nodeRadiusForDegree("note", 16));
  assert.equal(nodeRadiusForDegree("note", 10000), nodeRadiusForDegree("note", 100000));
  assert.ok(nodeRadiusForDegree("concept", 0) > nodeRadiusForDegree("note", 0));
});

test("dendrit deterministik per id, 6-9 cabang, dalam jangkauan", () => {
  const a = dendritePaths("konsep-tauhid", 14);
  const b = dendritePaths("konsep-tauhid", 14);
  assert.deepEqual(a, b);
  assert.ok(a.count >= 6 && a.count <= 9);
  assert.equal((a.primary.match(/M/g) ?? []).length, a.count);
  const coords = [...`${a.primary} ${a.branchlets}`.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) =>
    Math.abs(Number(m[0]))
  );
  assert.ok(Math.max(...coords) <= dendriteReach(14) + 1);
  assert.notEqual(dendritePaths("konsep-lain", 14).primary, a.primary);
});

test("akson melengkung, terpangkas di tepi soma, bouton di tujuan", () => {
  const g = axonGeometry({ x: 0, y: 0 }, { x: 200, y: 0 }, 12, 12, 1);
  assert.match(g.path, /^M9\.6,0 Q97\.6,[\d.]+ 185\.5,0$/);
  assert.ok(g.control.y > 0); // lengkung ke satu sisi
  assert.ok(g.midpoint.y > 0 && g.midpoint.y < g.control.y);
  assert.equal(g.distance, 200);
  const flipped = axonGeometry({ x: 0, y: 0 }, { x: 200, y: 0 }, 12, 12, -1);
  assert.ok(flipped.control.y < 0);
});

test("tanda lengkung dan durasi pulsa stabil serta terbatas", () => {
  assert.equal(axonCurveSign("relasi-1"), axonCurveSign("relasi-1"));
  assert.ok([1, -1].includes(axonCurveSign("relasi-2")));
  assert.equal(pulseDuration(10), 2.4);
  assert.equal(pulseDuration(10000), 6);
  assert.ok(pulseDuration(200) > pulseDuration(100));
});
