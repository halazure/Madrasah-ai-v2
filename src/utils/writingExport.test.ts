import test from "node:test";
import assert from "node:assert/strict";
import { buildMarkdownWithFrontmatter, countWords } from "./writingExport";

test("writing markdown export builds YAML frontmatter and body (WS-F)", () => {
  const md = buildMarkdownWithFrontmatter({
    title: "Draf Uji",
    content: "Paragraf pertama.\n\nParagraf kedua.",
    status: "draft",
    tags: ["fotosintesis", "biologi"],
    createdAt: Date.parse("2026-12-01T00:00:00.000Z"),
    updatedAt: Date.parse("2026-12-02T00:00:00.000Z"),
  });
  assert.match(md, /^---\ntitle: "Draf Uji"\nstatus: draft\n/);
  assert.match(md, /tags:\n  - "fotosintesis"\n  - "biologi"\n/);
  assert.match(md, /words: 4\n/);
  assert.match(md, /created: 2026-12-01T00:00:00\.000Z\n/);
  assert.match(md, /updated: 2026-12-02T00:00:00\.000Z\n/);
  assert.match(md, /# Draf Uji\n\nParagraf pertama\./);
});

test("writing markdown export handles empty title, tags, and content (WS-F)", () => {
  const md = buildMarkdownWithFrontmatter({
    title: "",
    content: "",
    status: "idea",
    tags: [],
    createdAt: 0,
    updatedAt: 0,
  });
  assert.match(md, /title: "Tanpa Judul"/);
  assert.match(md, /tags: \[\]/);
  assert.match(md, /words: 0\n/);
  // Judul dengan tanda kutip di-escape agar YAML tetap valid.
  const quoted = buildMarkdownWithFrontmatter({
    title: 'Kata "Kutipan"',
    content: "x",
    status: "idea",
    createdAt: 0,
    updatedAt: 0,
  });
  assert.match(quoted, /title: "Kata \\"Kutipan\\""/);
  assert.equal(countWords("  satu   dua\ntiga  "), 3);
});
