import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// W-1: WritingDetailPage pernah crash pada load penuh / deep link ke
// /writing/<id> (production: minified React error #310; dev: "Rendered more
// hooks than during the previous render").
// Penyebab: satu useEffect (penutup menu ekspor saat klik-di-luar) berada DI
// BAWAH early return `if (!draft)`. Pada load penuh, render pertama berjalan
// saat draft belum terhidrasi dari IndexedDB (48 hook, early return), lalu
// render berikutnya setelah draft ada mengeksekusi hook ke-49 -> urutan hook
// berubah -> React crash. Navigasi SPA tidak crash karena draft sudah ada
// sejak render pertama sehingga jumlah hook stabil.
// Test ini menjaga invarian Rules of Hooks secara statis: tidak boleh ada
// pemanggilan hook setelah early return komponen. Runner test repo
// (tsx --test) tidak menyediakan renderer DOM, jadi penjaga statis inilah
// yang dapat dijalankan di sini; perilaku live-nya diverifikasi lewat
// repro Playwright (full load /writing/<id> dengan data backup).
const PAGE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "modules",
  "writing",
  "WritingDetailPage.tsx"
);

const HOOK_CALL = /\b(useEffect|useState|useRef|useMemo|useCallback)\s*\(/g;

function hookCallsAfterEarlyReturn(source: string): string[] {
  const lines = source.split("\n");
  const earlyReturnIdx = lines.findIndex((line) => /^  if \(!draft\) \{$/.test(line));
  assert.notEqual(
    earlyReturnIdx,
    -1,
    "WritingDetailPage harus tetap memiliki early return `if (!draft) {`"
  );
  const offenders: string[] = [];
  for (let i = earlyReturnIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    // Abaikan komentar: hanya baris kode yang memanggil hook yang dihitung.
    const code = line.split("//")[0];
    const match = code.match(HOOK_CALL);
    if (match) {
      offenders.push(`${i + 1}: ${line.trim()} (hook: ${match.join(", ")})`);
    }
  }
  return offenders;
}

test("W-1: tidak ada hook setelah early return `if (!draft)` di WritingDetailPage", () => {
  const source = readFileSync(PAGE_PATH, "utf8");
  const offenders = hookCallsAfterEarlyReturn(source);
  assert.deepEqual(
    offenders,
    [],
    `Hook setelah early return akan mengubah jumlah hook antar-render ` +
      `saat draft belum terhidrasi (load penuh / deep link) dan melempar ` +
      `React error #310: ${offenders.join(" | ")}`
  );
});

test("W-1: useEffect klik-di-luar tetap ada dan berada sebelum early return", () => {
  const source = readFileSync(PAGE_PATH, "utf8");
  const lines = source.split("\n");
  const earlyReturnIdx = lines.findIndex((line) => /^  if \(!draft\) \{$/.test(line));
  const clickOutsideIdx = lines.findIndex((line) =>
    line.includes("handleClickOutside")
  );
  assert.notEqual(
    clickOutsideIdx,
    -1,
    "useEffect klik-di-luar (handleClickOutside) tidak boleh hilang saat perbaikan"
  );
  assert.ok(
    clickOutsideIdx < earlyReturnIdx,
    `useEffect klik-di-luar (baris ${clickOutsideIdx + 1}) harus berada ` +
      `SEBELUM early return (baris ${earlyReturnIdx + 1}), bukan setelahnya`
  );
});
