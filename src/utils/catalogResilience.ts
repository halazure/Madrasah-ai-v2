import type {
  BookCandidate,
  EditionLanguagePreference,
  MaterialType,
} from "../types";
import {
  MIN_AUTHOR_SCORE,
  MIN_TITLE_SCORE,
  computeAuthorMatchScore,
  computeLanguageBonus,
  computeTitleMatchScore,
  normalizeIsbn,
  pickPreferredIsbn,
  resolveCandidateLanguage,
  sanitizeCoverUrl,
} from "./bookMetadata.js";

export const GOOGLE_BOOKS_CACHE_TTL_MS = 15 * 60 * 1000;
export const GOOGLE_BOOKS_COOLDOWN_MS = 60 * 1000;
const GB_CACHE_PREFIX = "madrasah:gb-cache:v1:";
const GB_COOLDOWN_KEY = "madrasah:gb-cooldown-until:v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallbackStore = new Map<string, string>();

export function getSafeSessionStorage(): StorageLike {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore SecurityError in sandboxed contexts
  }
  return {
    getItem: (k) => memoryFallbackStore.get(k) ?? null,
    setItem: (k, v) => {
      memoryFallbackStore.set(k, v);
    },
    removeItem: (k) => {
      memoryFallbackStore.delete(k);
    },
  };
}

export function buildGoogleBooksCacheKey(params: {
  title: string;
  author: string;
  isbn: string;
  languagePref: EditionLanguagePreference;
}): string {
  const norm = [
    params.title.trim().toLowerCase(),
    params.author.trim().toLowerCase(),
    normalizeIsbn(params.isbn),
    params.languagePref,
  ].join("|");
  return `${GB_CACHE_PREFIX}${norm}`;
}

export function readCachedGoogleBooksResult(
  storage: StorageLike,
  key: string,
  now = Date.now()
): BookCandidate[] | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { timestamp?: number; candidates?: BookCandidate[] };
    if (
      typeof parsed?.timestamp !== "number" ||
      now - parsed.timestamp >= GOOGLE_BOOKS_CACHE_TTL_MS ||
      !Array.isArray(parsed.candidates)
    ) {
      storage.removeItem(key);
      return null;
    }
    return parsed.candidates;
  } catch {
    return null;
  }
}

export function writeCachedGoogleBooksResult(
  storage: StorageLike,
  key: string,
  candidates: BookCandidate[],
  now = Date.now()
): void {
  try {
    storage.setItem(
      key,
      JSON.stringify({
        timestamp: now,
        candidates,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function recordGoogleBooksRateLimit(
  storage: StorageLike,
  now = Date.now(),
  durationMs = GOOGLE_BOOKS_COOLDOWN_MS
): number {
  const until = now + durationMs;
  try {
    storage.setItem(GB_COOLDOWN_KEY, String(until));
  } catch {
    // Ignore storage errors
  }
  return until;
}

export function getGoogleBooksCooldownRemainingMs(
  storage: StorageLike,
  now = Date.now()
): number {
  try {
    const raw = storage.getItem(GB_COOLDOWN_KEY);
    if (!raw) return 0;
    const until = Number(raw);
    if (!Number.isFinite(until) || until <= now) {
      storage.removeItem(GB_COOLDOWN_KEY);
      return 0;
    }
    return until - now;
  } catch {
    return 0;
  }
}

/**
 * Status diagnostik per sumber katalog (M-5). Sebuah sumber tidak pernah
 * dilaporkan "berhasil" bila ia sebenarnya gagal, kehabisan kuota, timeout,
 * atau tidak dikonfigurasi.
 */
export type CatalogSourceStatus =
  | "ok"
  | "empty"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "unconfigured"
  | "skipped";

export interface CatalogSourceReport {
  /** Nama sumber, mis. "Open Library", "Google Books (server)". */
  name: string;
  status: CatalogSourceStatus;
  /** Jumlah kandidat mentah yang dikembalikan sumber sebelum dedup. */
  count: number;
}

export function classifyCatalogFetchResult(input: {
  /** Status HTTP (null bila request tidak pernah mendapat respons). */
  httpStatus?: number | null;
  /** True bila request dibatalkan karena batas waktu. */
  timedOut?: boolean;
  /** False bila kunci/API sumber tidak dikonfigurasi (hanya relevan untuk sumber berkunci). */
  keyPresent?: boolean;
  /** Jumlah kandidat yang dikembalikan. */
  count?: number;
}): CatalogSourceStatus {
  if (input.keyPresent === false) return "unconfigured";
  if (input.timedOut) return "timeout";
  const status = input.httpStatus;
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "unavailable";
  if (status === null || status === undefined || status === 0) return "unavailable";
  if (status >= 200 && status < 300) {
    return (input.count ?? 0) > 0 ? "ok" : "empty";
  }
  return "unavailable";
}

const CATALOG_SOURCE_STATUS_LABELS: Record<CatalogSourceStatus, string> = {
  ok: "berhasil",
  empty: "tidak ada hasil",
  rate_limited: "jeda kuota",
  timeout: "timeout",
  unavailable: "tidak tersedia",
  unconfigured: "tidak dikonfigurasi",
  skipped: "dilewati",
};

export function formatCatalogSourceStatus(status: CatalogSourceStatus): string {
  return CATALOG_SOURCE_STATUS_LABELS[status] || status;
}

export function stripBookSubtitle(rawTitle: string): string {
  const trimmed = String(rawTitle || "").trim();
  if (!trimmed) return "";

  let candidate = trimmed
    .replace(/\s*\([^)]{2,}\)\s*$/g, "")
    .replace(/\s*[:—–]\s+.+$/g, "")
    .replace(/\s+-\s+.+$/g, "")
    .trim();

  if (candidate.length < 3 || candidate === trimmed) {
    return "";
  }
  return candidate;
}

export function extractNormalizedDoi(rawInput: string): string | null {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const url = new URL(candidate);
      const host = url.hostname.toLowerCase();
      if (host !== "doi.org" && host !== "dx.doi.org" && !host.endsWith(".doi.org")) {
        return null;
      }
      candidate = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    } catch {
      return null;
    }
  } else {
    candidate = candidate.replace(/^doi\s*[:\s]+/i, "").trim();
  }

  candidate = candidate.replace(/[.,;)\]]+$/, "").trim();
  if (!/^10\.\d{4,9}\/[^\s]+$/i.test(candidate)) {
    return null;
  }
  return candidate;
}

export function isPrivateIpAddress(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const mappedPrefix = "::ffff:";
  const v4Candidate = clean.startsWith(mappedPrefix) ? clean.slice(mappedPrefix.length) : clean;

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v4Candidate)) {
    const parts = v4Candidate.split(".").map((n) => Number(n));
    if (parts.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  // SEC-03: normalisasi IPv6 murni-JS (file ini dipakai juga oleh bundle
  // klien, jadi tidak boleh mengimpor modul Node seperti `net`). Bentuk
  // non-kanonik seperti ::ffff:7f00:1 (loopback heksadesimal) sebelumnya lolos.
  const groups = expandIPv6Groups(clean);
  if (groups) {
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
    // Unspecified :: dan loopback ::1
    if (groups.every((g) => g === 0)) return true;
    if (g7 === 1 && g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return true;
    // Link-local fe80::/10
    if ((g0 & 0xffc0) === 0xfe80) return true;
    // Unique-local fc00::/7
    if ((g0 & 0xfe00) === 0xfc00) return true;
    // IPv4-mapped ::ffff:0:0/96 — terapkan pemeriksaan IPv4 pada 32 bit akhir.
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      const a = g6 >> 8;
      const b = g6 & 0xff;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      return false;
    }
    return false;
  }

  return false;
}

/** Kembangkan literal IPv6 (termasuk bentuk terkompresi `::`) menjadi 8 grup 16-bit. */
function expandIPv6Groups(addr: string): number[] | null {
  const clean = addr.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!clean || clean.includes(".")) return null;
  if (!/^[0-9a-f:]+$/.test(clean)) return null;
  const parts = clean.split("::");
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(":").filter(Boolean) : [];
  const tail = parts.length === 2 ? (parts[1] ? parts[1].split(":").filter(Boolean) : []) : [];
  if (parts.length === 1 && head.length !== 8) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (parts.length === 2 && missing < 1)) return null;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  const nums = groups.map((g) => parseInt(g, 16));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  return nums;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    const host = parsed.hostname.trim().toLowerCase();
    if (!host) return false;
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".lan")
    ) {
      return false;
    }
    // Reject hex/integer obfuscated hostnames and bare IP literals that are private
    if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
      return false;
    }
    if (host.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      if (isPrivateIpAddress(host)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function decodeHtmlEntities(input: string): string {
  return String(input || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

export interface ParsedHtmlMetadata {
  title: string;
  authorName?: string;
  publishedYear?: string;
  coverUrl?: string;
}

export function parseSafeHtmlMetadata(html: string, baseUrl: string): ParsedHtmlMetadata {
  const source = String(html || "").slice(0, 260000);
  const metaMap = new Map<string, string>();

  const metaTagRegex = /<meta\b([^>]{1,2000})>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaTagRegex.exec(source)) !== null) {
    const attrs = match[1];
    const keyMatch = attrs.match(/(?:name|property|itemprop)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const contentMatch = attrs.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawKey = (keyMatch?.[1] ?? keyMatch?.[2] ?? keyMatch?.[3] ?? "").trim().toLowerCase();
    const rawContent = decodeHtmlEntities(
      contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3] ?? ""
    );
    if (rawKey && rawContent && !metaMap.has(rawKey)) {
      metaMap.set(rawKey, rawContent);
    }
  }

  const titleTagMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawHtmlTitle = titleTagMatch
    ? decodeHtmlEntities(titleTagMatch[1].replace(/<[^>]+>/g, ""))
    : "";

  const title =
    metaMap.get("citation_title") ||
    metaMap.get("og:title") ||
    metaMap.get("twitter:title") ||
    metaMap.get("dc.title") ||
    rawHtmlTitle ||
    "";

  const rawAuthorCandidates = [
    metaMap.get("citation_author"),
    metaMap.get("author"),
    metaMap.get("dc.creator"),
    metaMap.get("dcterms.creator"),
    metaMap.get("article:author"),
  ];
  const authorName = rawAuthorCandidates.find(
    (a) => Boolean(a && !/^https?:\/\//i.test(a) && a.length <= 120)
  );

  const rawDate =
    metaMap.get("citation_publication_date") ||
    metaMap.get("citation_date") ||
    metaMap.get("article:published_time") ||
    metaMap.get("dc.date") ||
    "";
  const yearMatch = rawDate.match(/\b(1[5-9]\d{2}|20\d{2})\b/);

  const rawImage = metaMap.get("og:image") || metaMap.get("twitter:image") || "";
  let coverUrl = "";
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, baseUrl).toString();
      coverUrl = sanitizeCoverUrl(resolved);
    } catch {
      coverUrl = sanitizeCoverUrl(rawImage);
    }
  }

  return {
    title,
    authorName,
    publishedYear: yearMatch?.[1],
    coverUrl: coverUrl || undefined,
  };
}

export function estimatePageCountFromRange(rawPageStr: unknown): number {
  const str = String(rawPageStr || "").trim();
  if (!str) return 0;

  const rangeMatch = str.match(/(\d{1,4})\s*[-–—]\s*(\d{1,4})/);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (end >= start) {
      const diff = end - start + 1;
      return diff >= 1 && diff <= 2000 ? diff : 0;
    }
    return 0;
  }

  if (/^\d{1,4}$/.test(str)) {
    const val = parseInt(str, 10);
    return val >= 1 && val <= 5000 ? val : 0;
  }

  return 0;
}

function mapExternalWorkTypeToMaterial(rawType: unknown): MaterialType {
  const t = String(rawType || "").toLowerCase().trim();
  if (t === "book" || t === "monograph" || t === "edited-book") return "book";
  if (t === "book-chapter" || t === "report" || t === "book-section" || t === "paratext") {
    return "module";
  }
  return "article";
}

export function mapCrossrefWorkToCandidate(
  item: any,
  queryTitle: string,
  queryAuthor: string,
  languagePref: EditionLanguagePreference,
  exactDoiOrIsbn = false
): BookCandidate | null {
  const title = Array.isArray(item?.title)
    ? decodeHtmlEntities(String(item.title[0] || ""))
    : decodeHtmlEntities(String(item?.title || ""));
  if (!title) return null;

  const authors: string[] = Array.isArray(item?.author)
    ? item.author
        .map((a: any) =>
          [a?.given, a?.family].filter(Boolean).join(" ").trim() || String(a?.name || "").trim()
        )
        .filter(Boolean)
    : [];

  const titleScore = queryTitle ? computeTitleMatchScore(queryTitle, title) : 1;
  const authorScore = queryAuthor ? computeAuthorMatchScore(queryAuthor, authors) : 0;

  if (!exactDoiOrIsbn) {
    if (queryTitle && titleScore < MIN_TITLE_SCORE) return null;
    if (queryAuthor && authorScore < MIN_AUTHOR_SCORE) return null;
  }

  const doi = typeof item?.DOI === "string" ? item.DOI.trim() : "";
  const rawIsbns = Array.isArray(item?.ISBN) ? item.ISBN : [];
  const isbn = pickPreferredIsbn(rawIsbns, "");
  const totalPages = estimatePageCountFromRange(item?.page);

  const dateParts =
    item?.["published-print"]?.["date-parts"]?.[0] ||
    item?.["published-online"]?.["date-parts"]?.[0] ||
    item?.issued?.["date-parts"]?.[0];
  const publishedYear =
    Array.isArray(dateParts) && typeof dateParts[0] === "number" ? String(dateParts[0]) : undefined;

  const language = resolveCandidateLanguage(item?.language, isbn);
  const publisher =
    (Array.isArray(item?.["container-title"]) && item["container-title"][0]) ||
    item?.publisher ||
    undefined;

  const sourceUrl = doi
    ? `https://doi.org/${doi}`
    : typeof item?.URL === "string" && isSafeExternalUrl(item.URL)
      ? item.URL
      : undefined;

  const matchScore =
    (exactDoiOrIsbn ? 1.95 : titleScore + authorScore * 0.45) +
    computeLanguageBonus(language, languagePref);

  return {
    id: `cr-${doi || isbn || title.slice(0, 32)}`,
    title,
    author: authors[0] || undefined,
    isbn: isbn || undefined,
    totalPages,
    coverUrl: "",
    publisher: publisher ? String(publisher).trim() : undefined,
    publishedYear,
    language,
    source: "Crossref",
    sourceUrl,
    suggestedMaterialType: mapExternalWorkTypeToMaterial(item?.type),
    isEstimated: false,
    matchScore,
  };
}

export function mapOpenAlexWorkToCandidate(
  work: any,
  queryTitle: string,
  queryAuthor: string,
  languagePref: EditionLanguagePreference
): BookCandidate | null {
  const title = decodeHtmlEntities(String(work?.title || work?.display_name || ""));
  if (!title) return null;

  const authors: string[] = Array.isArray(work?.authorships)
    ? work.authorships
        .map((a: any) => String(a?.author?.display_name || "").trim())
        .filter(Boolean)
    : [];

  const titleScore = queryTitle ? computeTitleMatchScore(queryTitle, title) : 1;
  const authorScore = queryAuthor ? computeAuthorMatchScore(queryAuthor, authors) : 0;

  if (queryTitle && titleScore < MIN_TITLE_SCORE) return null;
  if (queryAuthor && authorScore < MIN_AUTHOR_SCORE) return null;

  const firstPage = parseInt(String(work?.biblio?.first_page || ""), 10);
  const lastPage = parseInt(String(work?.biblio?.last_page || ""), 10);
  let totalPages = 0;
  if (!isNaN(firstPage) && !isNaN(lastPage) && lastPage >= firstPage) {
    const diff = lastPage - firstPage + 1;
    if (diff >= 1 && diff <= 2000) totalPages = diff;
  }

  const rawDoi = typeof work?.doi === "string" ? extractNormalizedDoi(work.doi) : null;
  const landingUrl = work?.primary_location?.landing_page_url;
  const sourceUrl = rawDoi
    ? `https://doi.org/${rawDoi}`
    : typeof landingUrl === "string" && isSafeExternalUrl(landingUrl)
      ? landingUrl
      : typeof work?.id === "string" && isSafeExternalUrl(work.id)
        ? work.id
        : undefined;

  const language = resolveCandidateLanguage(work?.language);
  const publishedYear =
    typeof work?.publication_year === "number" ? String(work.publication_year) : undefined;
  const publisher = work?.primary_location?.source?.display_name
    ? String(work.primary_location.source.display_name).trim()
    : undefined;

  const oaId = typeof work?.id === "string" ? work.id.split("/").pop() || title.slice(0, 24) : title;

  return {
    id: `oa-${oaId}`,
    title,
    author: authors[0] || undefined,
    totalPages,
    coverUrl: "",
    publisher,
    publishedYear,
    language,
    source: "OpenAlex",
    sourceUrl,
    suggestedMaterialType: mapExternalWorkTypeToMaterial(work?.type),
    isEstimated: false,
    matchScore: titleScore + authorScore * 0.45 + computeLanguageBonus(language, languagePref),
  };
}

function readWikidataStringClaim(claims: any, propId: string): string {
  const arr = claims?.[propId];
  if (!Array.isArray(arr) || arr.length === 0) return "";
  for (const stmt of arr) {
    const val = stmt?.mainsnak?.datavalue?.value;
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function readWikidataQuantityClaim(claims: any, propId: string): number {
  const arr = claims?.[propId];
  if (!Array.isArray(arr) || arr.length === 0) return 0;
  for (const stmt of arr) {
    const raw = stmt?.mainsnak?.datavalue?.value?.amount;
    if (raw) {
      const parsed = Math.round(Number(String(raw).replace(/^\+/, "")));
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10000) return parsed;
    }
  }
  return 0;
}

function readWikidataYearClaim(claims: any, propId: string): string | undefined {
  const arr = claims?.[propId];
  if (!Array.isArray(arr) || arr.length === 0) return undefined;
  for (const stmt of arr) {
    const rawTime = stmt?.mainsnak?.datavalue?.value?.time;
    const match = String(rawTime || "").match(/\+?(\d{4})-/);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

export function extractWikidataAuthorIds(entity: any): string[] {
  const arr = entity?.claims?.P50;
  if (!Array.isArray(arr)) return [];
  const ids: string[] = [];
  for (const stmt of arr) {
    const qid = stmt?.mainsnak?.datavalue?.value?.id;
    if (typeof qid === "string" && /^Q\d+$/.test(qid)) {
      ids.push(qid);
    }
  }
  return ids.slice(0, 3);
}

export function mapWikidataEntityToCandidate(
  entity: any,
  queryTitle: string,
  queryAuthor: string,
  languagePref: EditionLanguagePreference,
  authorNamesMap: Record<string, string> = {}
): BookCandidate | null {
  const qid = String(entity?.id || "").trim();
  if (!qid) return null;

  const labels = entity?.labels || {};
  const title = String(
    labels.id?.value || labels.en?.value || labels.ar?.value || labels.ms?.value || ""
  ).trim();
  if (!title) return null;

  const authorIds = extractWikidataAuthorIds(entity);
  const authors = authorIds.map((id) => authorNamesMap[id]).filter(Boolean);

  const titleScore = queryTitle ? computeTitleMatchScore(queryTitle, title) : 1;
  const authorScore = queryAuthor ? computeAuthorMatchScore(queryAuthor, authors) : 0;

  if (queryTitle && titleScore < MIN_TITLE_SCORE) return null;
  if (queryAuthor && authorScore < MIN_AUTHOR_SCORE) return null;

  const isbn13 = readWikidataStringClaim(entity?.claims, "P212");
  const isbn10 = readWikidataStringClaim(entity?.claims, "P957");
  const isbn = pickPreferredIsbn([isbn13, isbn10], "");
  const totalPages = readWikidataQuantityClaim(entity?.claims, "P1104");
  const publishedYear = readWikidataYearClaim(entity?.claims, "P577");
  const commonsImage = readWikidataStringClaim(entity?.claims, "P18");
  const coverUrl = commonsImage
    ? sanitizeCoverUrl(
        `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(commonsImage)}?width=400`
      )
    : "";

  // Must carry meaningful factual metadata (author, ISBN, pages, year, or cover)
  if (!authors[0] && !isbn && totalPages === 0 && !publishedYear && !coverUrl) {
    return null;
  }

  const language = resolveCandidateLanguage(undefined, isbn);

  return {
    id: `wd-${qid}`,
    title,
    author: authors[0] || undefined,
    isbn: isbn || undefined,
    totalPages,
    coverUrl,
    publishedYear,
    language,
    source: "Wikidata",
    sourceUrl: `https://www.wikidata.org/wiki/${qid}`,
    suggestedMaterialType: "book",
    isEstimated: false,
    matchScore: titleScore + authorScore * 0.45 + computeLanguageBonus(language, languagePref),
  };
}

export function mapGoogleBooksItems(
  items: any[],
  queryTitle: string,
  queryAuthor: string,
  queryIsbn: string
): BookCandidate[] {
  const results: BookCandidate[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const vol = item?.volumeInfo;
    if (!vol?.title) continue;

    const identifiers: unknown[] = Array.isArray(vol.industryIdentifiers)
      ? vol.industryIdentifiers.map((idObj: any) => idObj?.identifier)
      : [];
    const preferredIsbn = pickPreferredIsbn(identifiers, queryIsbn);
    const exactIsbnHit = Boolean(
      queryIsbn && identifiers.some((x) => normalizeIsbn(x) === queryIsbn)
    );

    const candidateTitle = String(vol.title).trim();
    const titleScore = queryTitle ? computeTitleMatchScore(queryTitle, candidateTitle) : 1;
    const candidateAuthors: string[] = Array.isArray(vol.authors)
      ? vol.authors.map((a: any) => String(a || "").trim()).filter(Boolean)
      : [];
    const authorScore = queryAuthor ? computeAuthorMatchScore(queryAuthor, candidateAuthors) : 0;

    if (!exactIsbnHit) {
      if (queryTitle && titleScore < MIN_TITLE_SCORE) continue;
      if (queryAuthor && authorScore < MIN_AUTHOR_SCORE) continue;
    }

    const totalPages =
      typeof vol.pageCount === "number" && vol.pageCount > 0
        ? Math.round(vol.pageCount)
        : 0;
    const coverUrl = sanitizeCoverUrl(
      vol.imageLinks?.thumbnail || vol.imageLinks?.smallThumbnail || ""
    );

    if (totalPages === 0 && !coverUrl && !preferredIsbn) continue;

    const yearMatch = String(vol.publishedDate || "").match(/\d{4}/);
    const matchScore = exactIsbnHit ? 2.0 : titleScore + authorScore * 0.45;

    results.push({
      id: `gb-${item.id || preferredIsbn || i}`,
      title: candidateTitle,
      author: candidateAuthors[0] || undefined,
      isbn: preferredIsbn || undefined,
      totalPages,
      coverUrl,
      publisher: vol.publisher ? String(vol.publisher).trim() : undefined,
      publishedYear: yearMatch ? yearMatch[0] : undefined,
      language: resolveCandidateLanguage(vol.language, preferredIsbn),
      source: "Google Books",
      isEstimated: false,
      matchScore,
    });
  }

  return results;
}
