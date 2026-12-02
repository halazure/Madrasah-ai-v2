import test from "node:test";
import assert from "node:assert/strict";
import {
  GOOGLE_BOOKS_CACHE_TTL_MS,
  GOOGLE_BOOKS_COOLDOWN_MS,
  buildGoogleBooksCacheKey,
  classifyCatalogFetchResult,
  extractNormalizedDoi,
  formatCatalogSourceStatus,
  getGoogleBooksCooldownRemainingMs,
  isPrivateIpAddress,
  isSafeExternalUrl,
  mapCrossrefWorkToCandidate,
  mapGoogleBooksItems,
  mapOpenAlexWorkToCandidate,
  mapWikidataEntityToCandidate,
  parseSafeHtmlMetadata,
  readCachedGoogleBooksResult,
  recordGoogleBooksRateLimit,
  stripBookSubtitle,
  writeCachedGoogleBooksResult,
  type StorageLike,
} from "./catalogResilience";
import type { BookCandidate } from "../types";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test("Google Books session cache stores hits for 15 minutes and 429 cooldown blocks repeat hits for 60s", () => {
  const storage = createMemoryStorage();
  const key = buildGoogleBooksCacheKey({
    title: "Filosofi Teras",
    author: "Henry Manampiring",
    isbn: "",
    languagePref: "id",
  });
  const sample: BookCandidate[] = [
    {
      id: "gb-1",
      title: "Filosofi Teras",
      author: "Henry Manampiring",
      totalPages: 346,
      coverUrl: "",
      source: "Google Books",
      isEstimated: false,
    },
  ];

  const t0 = 1_700_000_000_000;
  writeCachedGoogleBooksResult(storage, key, sample, t0);
  assert.equal(readCachedGoogleBooksResult(storage, key, t0 + 10_000)?.length, 1);
  assert.equal(
    readCachedGoogleBooksResult(storage, key, t0 + GOOGLE_BOOKS_CACHE_TTL_MS + 1),
    null
  );

  recordGoogleBooksRateLimit(storage, t0);
  assert.equal(getGoogleBooksCooldownRemainingMs(storage, t0 + 15_000), GOOGLE_BOOKS_COOLDOWN_MS - 15_000);
  assert.equal(getGoogleBooksCooldownRemainingMs(storage, t0 + GOOGLE_BOOKS_COOLDOWN_MS + 1), 0);
});

test("stripBookSubtitle removes colon/dash/parenthetical subtitles cleanly", () => {
  assert.equal(
    stripBookSubtitle("Atomic Habits: Perubahan Kecil yang Memberikan Hasil Luar Biasa"),
    "Atomic Habits"
  );
  assert.equal(stripBookSubtitle("Filosofi Teras (Edisi Revisi)"), "Filosofi Teras");
  assert.equal(stripBookSubtitle("Ihya Ulumuddin - Jilid 1"), "Ihya Ulumuddin");
  assert.equal(stripBookSubtitle("Bumi Manusia"), "");
  assert.equal(stripBookSubtitle("Al: Kitab"), "");
});

test("extractNormalizedDoi and isSafeExternalUrl validate DOIs and block SSRF targets", () => {
  assert.equal(extractNormalizedDoi("10.1038/nphys1170"), "10.1038/nphys1170");
  assert.equal(extractNormalizedDoi("doi:10.1038/nphys1170."), "10.1038/nphys1170");
  assert.equal(extractNormalizedDoi("https://doi.org/10.1145/3368089.3409741"), "10.1145/3368089.3409741");
  assert.equal(extractNormalizedDoi("https://journal.example.org/article"), null);

  assert.equal(isSafeExternalUrl("https://ejournal.uin-suka.ac.id/paper"), true);
  assert.equal(isSafeExternalUrl("http://127.0.0.1:3000/api"), false);
  assert.equal(isSafeExternalUrl("http://localhost:8080"), false);
  assert.equal(isSafeExternalUrl("http://169.254.169.254/latest/meta-data"), false);
  assert.equal(isSafeExternalUrl("http://192.168.1.10/admin"), false);
  assert.equal(isSafeExternalUrl("http://[::1]:3000"), false);
  assert.equal(isSafeExternalUrl("file:///etc/passwd"), false);
});

test("parseSafeHtmlMetadata extracts citation/OG tags and resolves relative cover URLs", () => {
  const html = `
    <html>
      <head>
        <title>Fallback Title | Journal Site</title>
        <meta property="og:title" content="Epistemologi Ilmu &amp; Adab" />
        <meta name="citation_author" content="Prof. Syed Muhammad Naquib al-Attas" />
        <meta content="2021-05-10" name="citation_publication_date" />
        <meta property="og:image" content="/assets/cover.jpg" />
      </head>
    </html>
  `;
  const parsed = parseSafeHtmlMetadata(html, "https://jurnal.example.ac.id/artikel/12");
  assert.deepEqual(parsed, {
    title: "Epistemologi Ilmu & Adab",
    authorName: "Prof. Syed Muhammad Naquib al-Attas",
    publishedYear: "2021",
    coverUrl: "https://jurnal.example.ac.id/assets/cover.jpg",
  });
});

test("external catalog mappers normalize Crossref, OpenAlex, Wikidata, and Google Books candidates", () => {
  const crossref = mapCrossrefWorkToCandidate(
    {
      DOI: "10.1234/madrasah.2024",
      title: ["Pendidikan Adab Digital"],
      author: [{ given: "Ahmad", family: "Fauzi" }],
      type: "journal-article",
      page: "12-28",
      "container-title": ["Jurnal Tarbiyah"],
      issued: { "date-parts": [[2024]] },
      language: "id",
    },
    "Pendidikan Adab Digital",
    "Ahmad Fauzi",
    "id"
  );
  assert.ok(crossref);
  assert.equal(crossref.source, "Crossref");
  assert.equal(crossref.totalPages, 17);
  assert.equal(crossref.suggestedMaterialType, "article");
  assert.equal(crossref.sourceUrl, "https://doi.org/10.1234/madrasah.2024");

  const openAlex = mapOpenAlexWorkToCandidate(
    {
      id: "https://openalex.org/W12345",
      doi: "https://doi.org/10.5555/oa.99",
      title: "Pendidikan Adab Digital",
      type: "book",
      publication_year: 2023,
      language: "id",
      authorships: [{ author: { display_name: "Ahmad Fauzi" } }],
      biblio: { first_page: "1", last_page: "220" },
    },
    "Pendidikan Adab Digital",
    "",
    "all"
  );
  assert.ok(openAlex);
  assert.equal(openAlex.source, "OpenAlex");
  assert.equal(openAlex.totalPages, 220);
  assert.equal(openAlex.suggestedMaterialType, "book");

  const wikidata = mapWikidataEntityToCandidate(
    {
      id: "Q99999",
      labels: { id: { value: "Ihya Ulumuddin" } },
      claims: {
        P50: [{ mainsnak: { datavalue: { value: { id: "Q101" } } } }],
        P1104: [{ mainsnak: { datavalue: { value: { amount: "+450" } } } }],
        P577: [{ mainsnak: { datavalue: { value: { time: "+1105-00-00T00:00:00Z" } } } }],
      },
    },
    "Ihya Ulumuddin",
    "Al-Ghazali",
    "all",
    { Q101: "Al-Ghazali" }
  );
  assert.ok(wikidata);
  assert.equal(wikidata.source, "Wikidata");
  assert.equal(wikidata.author, "Al-Ghazali");
  assert.equal(wikidata.totalPages, 450);
  assert.equal(wikidata.publishedYear, "1105");
  assert.equal(wikidata.sourceUrl, "https://www.wikidata.org/wiki/Q99999");

  const gb = mapGoogleBooksItems(
    [
      {
        id: "vol-1",
        volumeInfo: {
          title: "Filosofi Teras",
          authors: ["Henry Manampiring"],
          pageCount: 346,
          industryIdentifiers: [{ identifier: "9786024125189" }],
          imageLinks: { thumbnail: "http://books.google.com/cover.jpg?edge=curl" },
        },
      },
    ],
    "Filosofi Teras",
    "Henry Manampiring",
    ""
  );
  assert.equal(gb.length, 1);
  assert.equal(gb[0].language, "id");
  assert.equal(gb[0].coverUrl, "https://books.google.com/cover.jpg");
});

test("catalog source status classification never reports a failed source as ok (M-5)", () => {
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: 200, count: 3 }),
    "ok"
  );
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: 200, count: 0 }),
    "empty"
  );
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: 429, count: 0 }),
    "rate_limited"
  );
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: null, timedOut: true }),
    "timeout"
  );
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: 403, count: 0 }),
    "unavailable"
  );
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: null, timedOut: false }),
    "unavailable"
  );
  assert.equal(
    classifyCatalogFetchResult({ httpStatus: 200, count: 5, keyPresent: false }),
    "unconfigured"
  );
  assert.equal(formatCatalogSourceStatus("rate_limited"), "jeda kuota");
  assert.equal(formatCatalogSourceStatus("unconfigured"), "tidak dikonfigurasi");
  assert.equal(formatCatalogSourceStatus("ok"), "berhasil");
});

test("isPrivateIpAddress menolak bentuk IPv6 non-kanonik (SEC-03)", () => {
  // Loopback dalam bentuk heksadesimal — sebelumnya lolos.
  assert.equal(isPrivateIpAddress("::ffff:7f00:1"), true);
  assert.equal(isPrivateIpAddress("::ffff:7f00:0001"), true);
  assert.equal(isPrivateIpAddress("0:0:0:0:0:0:0:1"), true);
  assert.equal(isPrivateIpAddress("::1"), true);
  assert.equal(isPrivateIpAddress("::"), true);
  assert.equal(isPrivateIpAddress("fe80::1"), true);
  assert.equal(isPrivateIpAddress("fd00::1"), true);
  assert.equal(isPrivateIpAddress("fc00::1"), true);
  assert.equal(isPrivateIpAddress("::ffff:127.0.0.1"), true);
  assert.equal(isPrivateIpAddress("::ffff:0a00:0001"), true);
  // Publik — harus lolos.
  assert.equal(isPrivateIpAddress("8.8.8.8"), false);
  assert.equal(isPrivateIpAddress("::ffff:0808:0808"), false);
  assert.equal(isPrivateIpAddress("2001:4860:4860::8888"), false);
});
