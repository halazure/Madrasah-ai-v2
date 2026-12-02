import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_AUTHOR_SCORE,
  MIN_TITLE_SCORE,
  applyCatalogCandidateToForm,
  buildArchiveSearchQuery,
  computeAuthorMatchScore,
  computeTitleMatchScore,
  deduplicateAndRankCandidates,
  findAllDuplicateBooks,
  findDuplicateBook,
  formatLanguageLabel,
  inferLanguageFromIsbn,
  isRejectedArchiveEntry,
  normalizeLanguageCode,
  parseCatalogSearchInput,
  resolveCandidateLanguage,
  resolveInitialBookProgress,
  resolveMaterialCoverForSave,
  validateMaterialForm,
} from "./bookMetadata";
import type { Author, Book, BookCandidate } from "../types";

test("rejects derivative titles and same-surname author mismatches", () => {
  assert.equal(computeTitleMatchScore("Atomic Habits", "Summary of Atomic Habits"), 0);
  assert.equal(computeTitleMatchScore("Atomic Habits", "Atomic Habits Daily Calendar 2025"), 0);
  assert.ok(
    computeTitleMatchScore(
      "Atomic Habits",
      "Atomic Habits: An Easy & Proven Way to Build Good Habits & Break Bad Ones"
    ) >= MIN_TITLE_SCORE
  );

  assert.equal(computeAuthorMatchScore("James Clear", ["John Clear"]) < MIN_AUTHOR_SCORE, true);
  assert.equal(computeAuthorMatchScore("James Clear", ["James Clear"]), 1);
  assert.ok(
    computeAuthorMatchScore("Pramoedya Ananta Toer", ["Toer, Pramoedya Ananta"]) >= MIN_AUTHOR_SCORE
  );
});

test("filters Digital Archive journal articles, pirated mirrors, and test uploads", () => {
  assert.equal(
    isRejectedArchiveEntry(
      "32-ijels-111202042-diexsisin",
      "Diexsis in Novel Bumi Manusia and Bukan Pasar Malam by Pramoedya Ananta Toer",
      "Bumi Manusia"
    ),
    true
  );
  assert.equal(
    isRejectedArchiveEntry(
      "bumimanusiabytoerpramoedyaanantazlib.org",
      "Bumi Manusia By Toer Pramoedya Ananta (z Lib.org)",
      "Bumi Manusia"
    ),
    true
  );
  assert.equal(
    isRejectedArchiveEntry("tome-tjn142-1782445530457", "Atomic Habits test", "Atomic Habits"),
    true
  );
  assert.equal(
    isRejectedArchiveEntry("filosofiteras", "Filosofi Teras", "Filosofi Teras"),
    false
  );
});

test("builds safe Archive Lucene queries, parses smart queries, and normalizes/infers languages", () => {
  assert.equal(
    buildArchiveSearchQuery("Bumi Manusia: Edisi Baru", "Pramoedya (Toer)", ""),
    "title:(Bumi Manusia Edisi Baru) AND creator:(Pramoedya Toer) AND mediatype:(texts)"
  );
  assert.equal(
    buildArchiveSearchQuery("Atomic Habits", "James Clear", "978-0735211292"),
    'isbn:"9780735211292" AND mediatype:(texts)'
  );
  assert.deepEqual(parseCatalogSearchInput("978-602-06-3317-6", "James Clear"), {
    title: "",
    author: "James Clear",
    isbn: "9786020633176",
    isIsbnQuery: true,
  });
  assert.deepEqual(parseCatalogSearchInput("Ihya Ulumuddin", "Al-Ghazali"), {
    title: "Ihya Ulumuddin",
    author: "Al-Ghazali",
    isbn: "",
    isIsbnQuery: false,
  });
  assert.equal(normalizeLanguageCode("/languages/ind"), "id");
  assert.equal(normalizeLanguageCode("Indonesian"), "id");
  assert.equal(normalizeLanguageCode("eng"), "en");
  assert.equal(formatLanguageLabel("tur"), "Turki");
  assert.equal(inferLanguageFromIsbn("9786020633176"), "id");
  assert.equal(resolveCandidateLanguage(undefined, "978-623-00-1234-5"), "id");
});

test("deduplicates by ISBN while enriching missing fields across sources", () => {
  const olSparse: BookCandidate = {
    id: "ol-1",
    title: "Atomic Habits",
    author: "James Clear",
    isbn: "9781847941831",
    totalPages: 0,
    coverUrl: "",
    language: "en",
    source: "Open Library",
    isEstimated: false,
    matchScore: 1.4,
  };
  const archiveFull: BookCandidate = {
    id: "ia-1",
    title: "Atomic habits",
    author: "James Clear",
    isbn: "9781847941831",
    totalPages: 326,
    coverUrl: "https://archive.org/services/img/atomichabitseasy0000clea",
    language: "en",
    source: "Digital Archive",
    isEstimated: false,
    matchScore: 1.35,
  };
  const ranked = deduplicateAndRankCandidates([olSparse, archiveFull], "all", 6);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].totalPages, 326);
  assert.equal(ranked[0].coverUrl, "https://archive.org/services/img/atomichabitseasy0000clea");
});

test("detects duplicate books by ISBN or title+author and clamps initial progress", () => {
  const authors: Author[] = [
    { id: "a1", name: "James Clear", createdAt: 1, revision: 1, updatedAt: 1, syncStatus: "local_only" },
  ];
  const books: Book[] = [
    {
      id: "b1",
      title: "Atomic Habits",
      authorId: "a1",
      categoryId: null,
      isbn: "9780735211292",
      status: "reading",
      progress: 50,
      totalPages: 320,
      createdAt: 1,
      revision: 1,
      updatedAt: 1,
      syncStatus: "local_only",
    },
  ];

  assert.equal(findDuplicateBook(books, authors, { title: "atomic habits" })?.id, "b1");
  assert.equal(findDuplicateBook(books, authors, { title: "Other", isbn: "978-0735211292" })?.id, "b1");
  assert.equal(
    findDuplicateBook(books, authors, { title: "Atomic Habits", authorName: "John Clear" }),
    null
  );

  assert.equal(resolveInitialBookProgress("finished", "10", 320), 320);
  assert.equal(resolveInitialBookProgress("reading", "42", 320), 42);
  assert.equal(resolveInitialBookProgress("reading", "999", 320), 320);
  assert.equal(resolveInitialBookProgress("owned", "42", 320), 0);
});

test("duplicate detection: case, spacing, ISBN variants, and different editions (M-1)", () => {
  const authors: Author[] = [
    { id: "a1", name: "James Clear", createdAt: 1, revision: 1, updatedAt: 1, syncStatus: "local_only" },
    { id: "a2", name: "Penulis Dummy", createdAt: 1, revision: 1, updatedAt: 1, syncStatus: "local_only" },
  ];
  const base = {
    authorId: "a1",
    categoryId: null,
    status: "owned" as const,
    progress: 0,
    createdAt: 1,
    revision: 1,
    updatedAt: 1,
    syncStatus: "local_only" as const,
  };
  const books: Book[] = [
    { ...base, id: "b1", title: "Atomic Habits", isbn: "9780735211292", totalPages: 320 },
    { ...base, id: "b2", title: "FAT Buku Manual", authorId: "a2", isbn: undefined, totalPages: undefined },
  ];

  // Judul dan penulis identik.
  assert.equal(
    findDuplicateBook(books, authors, { title: "Atomic Habits", authorName: "James Clear" })?.id,
    "b1"
  );
  // Perbedaan kapitalisasi.
  assert.equal(
    findDuplicateBook(books, authors, { title: "ATOMIC HABITS", authorName: "james clear" })?.id,
    "b1"
  );
  // Spasi berlebih di awal, akhir, dan tengah.
  assert.equal(
    findDuplicateBook(books, authors, { title: "  Atomic   Habits  ", authorName: "  James  Clear " })?.id,
    "b1"
  );
  // ISBN identik, termasuk varian dengan tanda hubung.
  assert.equal(
    findDuplicateBook(books, authors, { title: "Lain", isbn: "978-0735211292" })?.id,
    "b1"
  );
  // Judul sama, penulis berbeda -> bukan duplikat.
  assert.equal(
    findDuplicateBook(books, authors, { title: "Atomic Habits", authorName: "John Clear" }),
    null
  );
  // Judul sama, penulis sama, ISBN berbeda -> edisi berbeda, bukan duplikat.
  assert.equal(
    findDuplicateBook(books, authors, {
      title: "Atomic Habits",
      authorName: "James Clear",
      isbn: "9781847941834",
    }),
    null
  );
  // ISBN ada pada input tapi kosong pada buku tersimpan -> cocok lewat judul+penulis.
  assert.equal(
    findDuplicateBook(books, authors, { title: "FAT Buku Manual", authorName: "Penulis Dummy" })?.id,
    "b2"
  );
  // Metadata penulis kosong, judul sama -> cocok lewat judul.
  assert.equal(findDuplicateBook(books, authors, { title: "FAT Buku Manual" })?.id, "b2");
  // Judul terlalu pendek -> bukan duplikat.
  assert.equal(findDuplicateBook(books, authors, { title: "A" }), null);
});

test("findAllDuplicateBooks groups existing duplicates without mutating data (M-1)", () => {
  const authors: Author[] = [
    { id: "a1", name: "James Clear", createdAt: 1, revision: 1, updatedAt: 1, syncStatus: "local_only" },
  ];
  const base = {
    authorId: "a1",
    categoryId: null,
    status: "owned" as const,
    progress: 0,
    createdAt: 1,
    revision: 1,
    updatedAt: 1,
    syncStatus: "local_only" as const,
  };
  const books: Book[] = [
    { ...base, id: "b1", title: "Atomic Habits", isbn: "9780735211292", totalPages: 320 },
    { ...base, id: "b2", title: "atomic habits", isbn: "9780735211292", totalPages: 320 },
    { ...base, id: "b3", title: "Atomic Habits", isbn: "9781847941834", totalPages: 320 },
    { ...base, id: "b4", title: "Buku Lain", isbn: undefined, totalPages: undefined },
  ];

  const groups = findAllDuplicateBooks(books, authors);
  // b1 dan b2 satu kelompok; b3 (ISBN berbeda = edisi berbeda) dan b4 tidak masuk.
  assert.equal(groups.length, 1);
  assert.deepEqual(
    groups[0].map((b) => b.id).sort(),
    ["b1", "b2"]
  );
  // Data asli tidak berubah.
  assert.equal(books.length, 4);
  assert.equal(findAllDuplicateBooks([], authors).length, 0);
});

test("candidate application clears stale attributes and form validation catches broken inputs", () => {
  const cleared = applyCatalogCandidateToForm({
    id: "ia-only-title",
    title: "Kitab Al-Hikam",
    totalPages: 0,
    coverUrl: "",
    source: "Digital Archive",
    isEstimated: false,
  });
  assert.deepEqual(cleared, {
    title: "Kitab Al-Hikam",
    authorName: "",
    isbn: "",
    totalPages: "",
    coverUrl: "",
    sourceUrl: "",
    suggestedMaterialType: undefined,
  });

  assert.equal(resolveMaterialCoverForSave("https://example.com/broken.jpg", "error"), undefined);
  assert.equal(
    resolveMaterialCoverForSave("data:image/webp;base64,AAAA", "loaded"),
    "data:image/webp;base64,AAAA"
  );

  const invalid = validateMaterialForm({
    title: "   ",
    totalPages: "200",
    status: "reading",
    initialProgress: "250",
    sourceUrl: "not-a-url",
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.sourceUrl);

  const overflow = validateMaterialForm({
    title: "Filsafat Ilmu",
    totalPages: "200",
    status: "reading",
    initialProgress: "250",
  });
  assert.equal(overflow.valid, false);
  assert.ok(overflow.errors.initialProgress);

  const ok = validateMaterialForm({
    title: "Filsafat Ilmu",
    totalPages: "200",
    status: "reading",
    initialProgress: "45",
    sourceUrl: "https://journal.example.org/paper",
  });
  assert.equal(ok.valid, true);
});
