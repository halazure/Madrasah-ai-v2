/**
 * WS-F: builder ekspor Markdown tulisan (dipakai Salin Markdown dan Unduh
 * .md di WritingDetailPage). Diekstrak menjadi fungsi murni agar dapat
 * diuji tanpa peramban (clipboard/unduhan tetap diuji manual di UI).
 */
export interface WritingExportInput {
  title: string;
  content: string;
  status: string;
  tags?: string[];
  createdAt: number;
  updatedAt: number;
}

export function countWords(content: string): number {
  return String(content || "")
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}

export function buildMarkdownWithFrontmatter(input: WritingExportInput): string {
  const title = (input.title || "Tanpa Judul").trim() || "Tanpa Judul";
  const tagsList =
    input.tags && input.tags.length > 0
      ? `\ntags:\n${input.tags.map((t) => `  - "${t}"`).join("\n")}`
      : "\ntags: []";

  return `---
title: "${title.replace(/"/g, '\\"')}"
status: ${input.status}${tagsList}
words: ${countWords(input.content)}
created: ${new Date(input.createdAt).toISOString()}
updated: ${new Date(input.updatedAt).toISOString()}
---

# ${title}

${input.content}
`;
}
