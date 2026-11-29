import type { BookCandidate, EditionLanguagePreference } from "../types";
import { normalizeIsbn } from "../utils/bookMetadata";
import {
  buildGoogleBooksCacheKey,
  getGoogleBooksCooldownRemainingMs,
  getSafeSessionStorage,
  mapGoogleBooksItems,
  readCachedGoogleBooksResult,
  recordGoogleBooksRateLimit,
  stripBookSubtitle,
  writeCachedGoogleBooksResult,
} from "../utils/catalogResilience";

export interface BrowserCatalogResult {
  candidates: BookCandidate[];
  rateLimited: boolean;
  fromCache?: boolean;
  cooldownRemainingSec?: number;
  error?: string;
}

interface RawGoogleBooksFetch {
  items: any[];
  rateLimited: boolean;
  error?: string;
}

async function fetchGoogleBooksVolumes(
  queryUrl: string,
  timeoutMs = 6500
): Promise<RawGoogleBooksFetch> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(queryUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (res.status === 429) {
      return {
        items: [],
        rateLimited: true,
        error: "Batas permintaan Google Books browser tercapai.",
      };
    }
    if (!res.ok) {
      return {
        items: [],
        rateLimited: false,
        error: `Google Books merespons status ${res.status}.`,
      };
    }

    const data = (await res.json()) as { items?: any[] };
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      rateLimited: false,
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    const isAbort = err?.name === "AbortError";
    return {
      items: [],
      rateLimited: false,
      error: isAbort ? "Waktu pencarian Google Books habis." : "Gagal terhubung ke Google Books.",
    };
  }
}

export async function fetchGoogleBooksFromBrowser(
  title: string,
  author: string,
  isbn: string,
  languagePref: EditionLanguagePreference = "all",
  forceRefresh = false
): Promise<BrowserCatalogResult> {
  const cleanTitle = title.trim();
  const cleanAuthor = author.trim();
  const cleanIsbn = normalizeIsbn(isbn);

  if (!cleanTitle && !cleanIsbn) {
    return { candidates: [], rateLimited: false };
  }

  const storage = getSafeSessionStorage();
  const cacheKey = buildGoogleBooksCacheKey({
    title: cleanTitle,
    author: cleanAuthor,
    isbn: cleanIsbn,
    languagePref,
  });

  if (!forceRefresh) {
    const cached = readCachedGoogleBooksResult(storage, cacheKey);
    if (cached !== null) {
      return {
        candidates: cached,
        rateLimited: false,
        fromCache: true,
      };
    }
  }

  const cooldownMs = getGoogleBooksCooldownRemainingMs(storage);
  if (cooldownMs > 0) {
    const sec = Math.max(1, Math.ceil(cooldownMs / 1000));
    return {
      candidates: [],
      rateLimited: true,
      cooldownRemainingSec: sec,
      error: `Kuota Google Books peramban sedang jeda (${sec} dtk). Sumber katalog lain tetap aktif.`,
    };
  }

  const base = "https://www.googleapis.com/books/v1/volumes";
  const allItems: any[] = [];
  let rateLimited = false;
  let lastError: string | undefined;

  if (cleanIsbn) {
    const res = await fetchGoogleBooksVolumes(
      `${base}?q=isbn:${encodeURIComponent(cleanIsbn)}&maxResults=10&printType=books`
    );
    allItems.push(...res.items);
    rateLimited = res.rateLimited;
    lastError = res.error;
  }

  if (allItems.length === 0 && cleanTitle && !rateLimited) {
    const wordCount = cleanTitle.split(/\s+/).filter(Boolean).length;
    const titleClause =
      wordCount <= 4
        ? `intitle:${encodeURIComponent(`"${cleanTitle}"`)}`
        : `intitle:${encodeURIComponent(cleanTitle)}`;
    const parts: string[] = [titleClause];
    if (cleanAuthor) {
      parts.push(`inauthor:${encodeURIComponent(`"${cleanAuthor}"`)}`);
    }
    const langParam = languagePref === "id" ? "&langRestrict=id" : "";
    const first = await fetchGoogleBooksVolumes(
      `${base}?q=${parts.join("+")}&maxResults=12&printType=books${langParam}`
    );
    allItems.push(...first.items);
    rateLimited = first.rateLimited;
    lastError = first.error;

    // Single relaxed fallback (using stripped subtitle if present) only if NOT rate limited
    if (allItems.length === 0 && !rateLimited) {
      const relaxedTitle = stripBookSubtitle(cleanTitle) || cleanTitle;
      const relaxedQuery = cleanAuthor ? `${relaxedTitle} ${cleanAuthor}` : relaxedTitle;
      const second = await fetchGoogleBooksVolumes(
        `${base}?q=${encodeURIComponent(relaxedQuery)}&maxResults=12&printType=books`
      );
      allItems.push(...second.items);
      rateLimited = rateLimited || second.rateLimited;
      lastError = second.error || lastError;
    }
  }

  if (rateLimited) {
    recordGoogleBooksRateLimit(storage);
    return {
      candidates: [],
      rateLimited: true,
      cooldownRemainingSec: 60,
      error: lastError,
    };
  }

  const mapped = mapGoogleBooksItems(allItems, cleanTitle, cleanAuthor, cleanIsbn);
  if (!lastError || mapped.length > 0) {
    writeCachedGoogleBooksResult(storage, cacheKey, mapped);
  }

  return {
    candidates: mapped,
    rateLimited: false,
    error: mapped.length === 0 ? lastError : undefined,
  };
}
