import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Book as BookIcon,
  Check,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { fetchAiWithRetry, fetchWithAuth } from "../../lib/api";
import { fetchGoogleBooksFromBrowser } from "../../lib/bookCatalog";
import { useToastStore } from "../../store/toastStore";
import type {
  Author,
  Book,
  BookCandidate,
  BookInfoResponse,
  BookStatus,
  Category,
  EditionLanguagePreference,
  GroundingSourceLink,
  MaterialType,
  UrlMetadataResponse,
} from "../../types";
import {
  applyCatalogCandidateToForm,
  deduplicateAndRankCandidates,
  formatLanguageLabel,
  parseCatalogSearchInput,
  type MaterialFormValidationErrors,
} from "../../utils/bookMetadata";
import { cn } from "../../utils/cn";
import {
  formatCatalogSourceStatus,
  type CatalogSourceReport,
} from "../../utils/catalogResilience";
import { compressCoverImageFile } from "../../utils/imageCompression";
import { Button } from "../ui/Button";
import { MetadataRow } from "../ui/MetadataRow";
import { VoiceInputButton } from "../ui/VoiceInputButton";
import { CategoryPickerField } from "./CategoryPickerField";
import { ScanCoverEditor } from "./ScanCoverEditor";

export type MaterialEntryMode = "catalog" | "manual";
export type CoverLoadStatus = "idle" | "loading" | "loaded" | "error";

export interface MaterialFormValues {
  title: string;
  authorName: string;
  materialType: MaterialType;
  isbn: string;
  sourceUrl: string;
  totalPages: string;
  coverUrl: string;
  status: BookStatus;
  initialProgress: string;
  selectedCategoryId: string;
  isCreatingCategory: boolean;
  newCategoryName: string;
}

export function createInitialMaterialFormValues(
  book?: Book,
  authorName = ""
): MaterialFormValues {
  return {
    title: book?.title || "",
    authorName,
    materialType: book?.materialType || "book",
    isbn: book?.isbn || "",
    sourceUrl: book?.sourceUrl || "",
    totalPages: book?.totalPages ? String(book.totalPages) : "",
    coverUrl: book?.coverImage || "",
    status: book?.status || "owned",
    initialProgress: book?.progress ? String(book.progress) : "",
    selectedCategoryId: book?.categoryId || "",
    isCreatingCategory: false,
    newCategoryName: "",
  };
}

interface MaterialFormBodyProps {
  mode: "create" | "edit";
  entryMode: MaterialEntryMode;
  onEntryModeChange: (mode: MaterialEntryMode) => void;
  values: MaterialFormValues;
  onChange: (next: MaterialFormValues) => void;
  errors: MaterialFormValidationErrors;
  onClearError: (field: keyof MaterialFormValidationErrors) => void;
  coverStatus: CoverLoadStatus;
  onCoverStatusChange: (status: CoverLoadStatus) => void;
  authors: Author[];
  categories: Category[];
  onQuickCreateCategory: () => void;
  duplicateBook?: Book | null;
  onOpenExistingBook?: (bookId: string) => void;
  resetKey: string | boolean;
}

const LANGUAGE_OPTIONS: Array<{ value: EditionLanguagePreference; label: string }> = [
  { value: "all", label: "Semua Edisi" },
  { value: "id", label: "Indonesia" },
  { value: "original", label: "Inggris / Asli" },
];

const MATERIAL_TYPE_OPTIONS: Array<{ value: MaterialType; label: string }> = [
  { value: "book", label: "Buku" },
  { value: "kitab", label: "Kitab" },
  { value: "article", label: "Artikel" },
  { value: "module", label: "Modul" },
];

const ADD_STATUS_OPTIONS: Array<{ value: BookStatus; label: string }> = [
  { value: "wishlist", label: "Daftar Ingin" },
  { value: "owned", label: "Dimiliki" },
  { value: "reading", label: "Sedang Dibaca" },
  { value: "finished", label: "Selesai" },
  { value: "summarized", label: "Dirangkum" },
];

async function fetchServerCatalogFromApi(
  payload: {
    title: string;
    author: string;
    isbn: string;
    languagePref: EditionLanguagePreference;
    forceRefresh: boolean;
  },
  onLog: (msg: string) => void
): Promise<{ candidates: BookCandidate[]; sources: CatalogSourceReport[] }> {
  const res = await fetchWithAuth("/api/ai/book-info", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/x-ndjson",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let errMsg = "Gagal mencari di Open Library & Digital Archive.";
    try {
      const parsed = JSON.parse(await res.text());
      errMsg = typeof parsed?.error === "string" ? parsed.error : parsed?.error?.message || errMsg;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(errMsg);
  }

  if (!res.body) return { candidates: [], sources: [] };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalData: BookInfoResponse | null = null;
  let streamError: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (!line.trim()) continue;
      let parsed: any;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (parsed.type === "log" && parsed.message) {
        onLog(parsed.message);
      } else if (parsed.type === "result") {
        finalData = parsed.data as BookInfoResponse;
      } else if (parsed.type === "error") {
        streamError =
          typeof parsed.error === "string"
            ? parsed.error
            : parsed.error?.message || "Gagal mencari di katalog buku.";
      }
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }

  return {
    candidates: Array.isArray(finalData?.candidates) ? finalData.candidates : [],
    sources: Array.isArray(finalData?.sources) ? finalData.sources : [],
  };
}

async function fetchWebSearchCatalogFromApi(payload: {
  title: string;
  author: string;
  isbn: string;
  languagePref: EditionLanguagePreference;
}): Promise<{ candidates: BookCandidate[]; groundingSources: GroundingSourceLink[] }> {
  const res = await fetchAiWithRetry("/api/ai/book-info-web", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    candidates?: BookCandidate[];
    groundingSources?: GroundingSourceLink[];
    error?: string | { message?: string };
  };

  if (!res.ok) {
    const errMsg =
      typeof data?.error === "string"
        ? data.error
        : data?.error?.message || "Gagal mencari melalui Web Search AI.";
    throw new Error(errMsg);
  }

  return {
    candidates: Array.isArray(data?.candidates) ? data.candidates : [],
    groundingSources: Array.isArray(data?.groundingSources) ? data.groundingSources : [],
  };
}

async function fetchUrlMetadataFromApi(urlOrDoi: string): Promise<UrlMetadataResponse> {
  const res = await fetchWithAuth("/api/ai/url-metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ urlOrDoi }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<UrlMetadataResponse> & {
    error?: string | { message?: string };
  };

  if (!res.ok) {
    const errMsg =
      typeof data?.error === "string"
        ? data.error
        : data?.error?.message || "Gagal mengambil info dari tautan atau DOI tersebut.";
    throw new Error(errMsg);
  }

  return data as UrlMetadataResponse;
}

export function MaterialFormBody({
  mode,
  entryMode,
  onEntryModeChange,
  values,
  onChange,
  errors,
  onClearError,
  coverStatus,
  onCoverStatusChange,
  authors,
  categories,
  onQuickCreateCategory,
  duplicateBook,
  onOpenExistingBook,
  resetKey,
}: MaterialFormBodyProps) {
  const uid = useId();
  const addToast = useToastStore((state) => state.addToast);
  const updateToast = useToastStore((state) => state.updateToast);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchAuthor, setSearchAuthor] = useState("");
  const [languagePref, setLanguagePref] = useState<EditionLanguagePreference>("all");
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchingWeb, setIsSearchingWeb] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusKind, setStatusKind] = useState<"neutral" | "error">("neutral");
  const [candidates, setCandidates] = useState<BookCandidate[]>([]);
  const [appliedCandidate, setAppliedCandidate] = useState<BookCandidate | null>(null);
  // M-5: status diagnostik per sumber katalog dari pencarian terakhir.
  const [serverSources, setServerSources] = useState<CatalogSourceReport[]>([]);
  const [browserGbStatus, setBrowserGbStatus] = useState<{ rateLimited: boolean; count: number } | null>(null);

  const [showCoverUrlInput, setShowCoverUrlInput] = useState(false);
  const [isCompressingCover, setIsCompressingCover] = useState(false);
  const [coverUploadError, setCoverUploadError] = useState("");
  const [isFetchingUrlMeta, setIsFetchingUrlMeta] = useState(false);
  // Mode Scan: editor diluruskan-sampul untuk foto sampul dari HP.
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanEditorOpen, setScanEditorOpen] = useState(false);

  useEffect(() => {
    setSearchQuery(mode === "edit" ? values.isbn || values.title : "");
    setSearchAuthor(mode === "edit" ? values.authorName : "");
    setLanguagePref("all");
    setIsSearching(false);
    setIsSearchingWeb(false);
    setHasSearched(false);
    setStatusMessage("");
    setStatusKind("neutral");
    setCandidates([]);
    setAppliedCandidate(null);
    setShowCoverUrlInput(false);
    setCoverUploadError("");
    setIsFetchingUrlMeta(false);
  }, [resetKey]);

  // Track preview image load state whenever coverUrl changes
  useEffect(() => {
    const trimmed = values.coverUrl.trim();
    if (!trimmed) {
      onCoverStatusChange("idle");
      return;
    }
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      onCoverStatusChange("loaded");
      return;
    }
    if (!/^https?:\/\/.+/i.test(trimmed)) {
      onCoverStatusChange("error");
      return;
    }
    onCoverStatusChange("loading");
  }, [values.coverUrl]);

  const patchValues = (partial: Partial<MaterialFormValues>) => {
    onChange({ ...values, ...partial });
  };

  const runCatalogSearch = async (
    rawQueryOverride?: string,
    rawAuthorOverride?: string,
    forceRefresh = false
  ) => {
    const effectiveQuery = (rawQueryOverride ?? searchQuery).trim();
    const effectiveAuthor = (rawAuthorOverride ?? searchAuthor).trim();

    if (!effectiveQuery || isSearching || isSearchingWeb) {
      if (!effectiveQuery) {
        addToast({ type: "info", message: "Masukkan judul buku atau ISBN untuk mencari di katalog." });
      }
      return;
    }

    const parsedQuery = parseCatalogSearchInput(effectiveQuery, effectiveAuthor);
    setIsSearching(true);
    setStatusKind("neutral");
    setStatusMessage("Mencari di Google Books, Open Library, Digital Archive, Crossref, OpenAlex, dan Wikidata...");
    const toastId = addToast({ type: "loading", message: "Mencari katalog lintas sumber..." });

    const [gbSettled, serverSettled] = await Promise.allSettled([
      fetchGoogleBooksFromBrowser(
        parsedQuery.title,
        parsedQuery.author,
        parsedQuery.isbn,
        languagePref,
        forceRefresh
      ),
      fetchServerCatalogFromApi(
        {
          title: parsedQuery.title,
          author: parsedQuery.author,
          isbn: parsedQuery.isbn,
          languagePref,
          forceRefresh,
        },
        (msg) => setStatusMessage(msg)
      ),
    ]);

    const gbResult = gbSettled.status === "fulfilled" ? gbSettled.value : null;
    const gbCandidates = gbResult?.candidates || [];
    const gbRateLimited = gbResult?.rateLimited || false;
    const gbError = gbSettled.status === "fulfilled" ? gbResult?.error : "Google Books tidak merespons.";
    const serverResult =
      serverSettled.status === "fulfilled"
        ? serverSettled.value
        : { candidates: [] as BookCandidate[], sources: [] as CatalogSourceReport[] };
    const serverCandidates = serverResult.candidates;
    setServerSources(serverResult.sources);
    setBrowserGbStatus({ rateLimited: gbRateLimited, count: gbCandidates.length });
    const serverError =
      serverSettled.status === "rejected"
        ? serverSettled.reason?.message || "Server katalog gagal dihubungi."
        : null;

    const merged = deduplicateAndRankCandidates(
      [...gbCandidates, ...serverCandidates],
      languagePref,
      10
    );

    setIsSearching(false);
    setHasSearched(true);
    setCandidates(merged);

    if (merged.length === 0) {
      const hasUpstreamIssue = Boolean(serverError || gbRateLimited || gbError);
      const emptyMsg =
        serverError && gbRateLimited
          ? `${serverError} Kuota Google Books peramban juga sedang jeda — coba "Cari via Web (AI)" atau lanjutkan ke Isi Manual.`
          : serverError
          ? `${serverError} Tidak ditemukan kecocokan lain. Gunakan "Cari via Web (AI)" atau pindah ke Isi Manual.`
          : gbRateLimited
          ? "Batas kuota Google Books peramban tercapai dan katalog terbuka (Open Library, Digital Archive, Crossref, OpenAlex, Wikidata) belum menemukan kecocokan."
          : "Tidak ditemukan kecocokan di 6 katalog terbuka. Coba \"Cari via Web (AI)\" atau bawa kata kunci ke Isi Manual.";
      setStatusKind(hasUpstreamIssue ? "error" : "neutral");
      setStatusMessage(emptyMsg);
      updateToast(toastId, { type: hasUpstreamIssue ? "error" : "info", message: emptyMsg });
    } else {
      const cacheNote = gbResult?.fromCache ? " (sebagian dari cache sesi)" : "";
      const cooldownNote = gbRateLimited ? " · Google Books peramban sedang jeda kuota" : "";
      const msg = `Ditemukan ${merged.length} materi terverifikasi${cacheNote}${cooldownNote}. Ketuk untuk mengisi detail.`;
      setStatusKind("neutral");
      setStatusMessage(msg);
      updateToast(toastId, { type: "success", message: msg });
    }
  };

  const handleRunWebFallbackSearch = async () => {
    const effectiveQuery = searchQuery.trim();
    const effectiveAuthor = searchAuthor.trim();
    if (!effectiveQuery || isSearching || isSearchingWeb) return;

    const parsedQuery = parseCatalogSearchInput(effectiveQuery, effectiveAuthor);
    setIsSearchingWeb(true);
    setStatusKind("neutral");
    setStatusMessage("Mencari metadata faktual di web via Gemini Search Grounding...");
    const toastId = addToast({ type: "loading", message: "Menelusuri referensi web via AI..." });

    try {
      const webRes = await fetchWebSearchCatalogFromApi({
        title: parsedQuery.title,
        author: parsedQuery.author,
        isbn: parsedQuery.isbn,
        languagePref,
      });

      const merged = deduplicateAndRankCandidates(
        [...candidates, ...webRes.candidates],
        languagePref,
        10
      );
      setCandidates(merged);
      setHasSearched(true);

      if (webRes.candidates.length === 0 && merged.length === 0) {
        const msg =
          "Pencarian web AI juga belum menemukan kecocokan persis. Silakan lanjutkan dengan Isi Manual.";
        setStatusKind("neutral");
        setStatusMessage(msg);
        updateToast(toastId, { type: "info", message: msg });
      } else {
        const msg = `Pencarian web AI menemukan ${webRes.candidates.length} kandidat rujukan. Periksa ke sumber sebelum memilih.`;
        setStatusKind("neutral");
        setStatusMessage(msg);
        updateToast(toastId, { type: "success", message: msg });
      }
    } catch (err: any) {
      const msg = err?.message || "Gagal menjalankan pencarian web berbasis AI.";
      setStatusKind("error");
      setStatusMessage(msg);
      updateToast(toastId, { type: "error", message: msg });
    } finally {
      setIsSearchingWeb(false);
    }
  };

  const handleTransferQueryToManual = () => {
    const parsedQuery = parseCatalogSearchInput(searchQuery.trim(), searchAuthor.trim());
    onClearError("title");
    onClearError("sourceUrl");
    patchValues({
      title: parsedQuery.isIsbnQuery ? values.title : parsedQuery.title,
      authorName: parsedQuery.author || values.authorName,
      isbn: parsedQuery.isIsbnQuery ? parsedQuery.isbn : values.isbn,
    });
    onEntryModeChange("manual");
  };

  const handleSelectCandidate = (candidate: BookCandidate) => {
    const mapped = applyCatalogCandidateToForm(candidate);
    setAppliedCandidate(candidate);
    setCoverUploadError("");
    setShowCoverUrlInput(false);

    onClearError("title");
    onClearError("totalPages");
    onClearError("initialProgress");
    onClearError("sourceUrl");

    let resolvedType: MaterialType = values.materialType;
    if (mapped.suggestedMaterialType) {
      resolvedType =
        values.materialType === "kitab" && mapped.suggestedMaterialType === "book"
          ? "kitab"
          : mapped.suggestedMaterialType;
    } else if (values.materialType === "article" || values.materialType === "module") {
      resolvedType = "book";
    }

    patchValues({
      title: mapped.title,
      authorName: mapped.authorName,
      isbn: mapped.isbn,
      totalPages: mapped.totalPages,
      coverUrl: mapped.coverUrl,
      sourceUrl: mapped.sourceUrl,
      materialType: resolvedType,
    });

    onEntryModeChange("manual");
    addToast({
      type: "success",
      message: `Edisi "${mapped.title}" (${candidate.source}) diterapkan ke formulir.`,
    });
  };

  const handleFetchUrlMetadata = async () => {
    const raw = values.sourceUrl.trim();
    if (!raw || isFetchingUrlMeta) {
      if (!raw) {
        addToast({ type: "info", message: "Tempel URL web atau nomor DOI terlebih dahulu." });
      }
      return;
    }

    setIsFetchingUrlMeta(true);
    const toastId = addToast({ type: "loading", message: "Mengambil metadata dari tautan / DOI..." });

    try {
      const meta = await fetchUrlMetadataFromApi(raw);
      onClearError("title");
      onClearError("sourceUrl");
      onClearError("totalPages");
      setAppliedCandidate(null);

      patchValues({
        title: meta.title || values.title,
        authorName: meta.authorName || values.authorName,
        sourceUrl: meta.sourceUrl || values.sourceUrl,
        totalPages:
          typeof meta.totalPages === "number" && meta.totalPages > 0
            ? String(meta.totalPages)
            : values.totalPages,
        coverUrl: meta.coverUrl || values.coverUrl,
        materialType: meta.suggestedMaterialType || values.materialType,
      });

      updateToast(toastId, {
        type: "success",
        message: `Metadata "${meta.title}" berhasil diambil.`,
      });
    } catch (err: any) {
      const msg = err?.message || "Gagal mengambil info dari tautan tersebut.";
      updateToast(toastId, { type: "error", message: msg });
    } finally {
      setIsFetchingUrlMeta(false);
    }
  };

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runCatalogSearch(undefined, undefined, false);
    }
  };

  const handleLocalCoverUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    // Validasi ringan sebelum membuka editor Mode Scan (pesan sama dengan
    // jalur kompresi biasa); pemuatan di editor memvalidasi sekali lagi.
    if (!file.type.startsWith("image/")) {
      const msg = "Berkas yang dipilih bukan gambar (JPG, PNG, atau WebP).";
      setCoverUploadError(msg);
      addToast({ type: "error", message: msg });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      const msg = "Ukuran berkas gambar maksimal 10 MB.";
      setCoverUploadError(msg);
      addToast({ type: "error", message: msg });
      return;
    }
    setCoverUploadError("");
    setScanFile(file);
    setScanEditorOpen(true);
  };

  const handleUseScannedCover = (dataUrl: string) => {
    patchValues({ coverUrl: dataUrl });
    setShowCoverUrlInput(false);
    setScanEditorOpen(false);
    setScanFile(null);
    addToast({ type: "success", message: "Hasil scan siap digunakan." });
  };

  const handleUseOriginalCover = async () => {
    const file = scanFile;
    setScanEditorOpen(false);
    setScanFile(null);
    if (!file) return;

    setCoverUploadError("");
    setIsCompressingCover(true);
    try {
      const compressed = await compressCoverImageFile(file);
      patchValues({ coverUrl: compressed.dataUrl });
      setShowCoverUrlInput(false);
      addToast({ type: "success", message: "Sampul lokal siap digunakan." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal memproses gambar sampul.";
      setCoverUploadError(msg);
      addToast({ type: "error", message: msg });
    } finally {
      setIsCompressingCover(false);
    }
  };

  const handleLookupIsbnFromManual = () => {
    const cleanIsbn = values.isbn.trim();
    if (!cleanIsbn) return;
    setSearchQuery(cleanIsbn);
    setSearchAuthor("");
    onEntryModeChange("catalog");
    runCatalogSearch(cleanIsbn, "", false);
  };

  const isBookOrKitab = values.materialType === "book" || values.materialType === "kitab";
  const authorListId = `${uid}-authors`;
  const titleId = `${uid}-title`;
  const authorId = `${uid}-author`;
  const pagesId = `${uid}-pages`;
  const isbnId = `${uid}-isbn`;
  const sourceUrlId = `${uid}-source-url`;
  const coverUrlId = `${uid}-cover-url`;
  const progressId = `${uid}-progress`;

  const parsedTotal = parseInt(values.totalPages, 10);
  const parsedCurrent = parseInt(values.initialProgress, 10);
  const previewPct =
    !isNaN(parsedTotal) && parsedTotal > 0 && !isNaN(parsedCurrent) && parsedCurrent >= 0
      ? Math.min(100, Math.round((parsedCurrent / parsedTotal) * 100))
      : null;

  return (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Cara pengisian materi"
        className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl border border-gray-200/70"
      >
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === "catalog"}
          onClick={() => onEntryModeChange("catalog")}
          className={cn(
            "min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap",
            entryMode === "catalog"
              ? "bg-white text-gray-900 shadow-xs"
              : "text-gray-600 hover:text-gray-900"
          )}
        >
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span>Cari Katalog</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === "manual"}
          onClick={() => onEntryModeChange("manual")}
          className={cn(
            "min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap",
            entryMode === "manual"
              ? "bg-white text-gray-900 shadow-xs"
              : "text-gray-600 hover:text-gray-900"
          )}
        >
          <span>Isi Manual</span>
          {values.title.trim() ? (
            <span className="text-[11px] font-mono text-gray-400 hidden sm:inline">· Detail</span>
          ) : null}
        </button>
      </div>

      {entryMode === "catalog" ? (
        <div className="space-y-3.5">
          <div className="p-3.5 rounded-2xl border border-gray-200 bg-gray-50/70 space-y-3">
            {/* Smart Query Input + Voice + Search CTA */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex items-center gap-1.5 flex-1 min-w-0 bg-white border border-gray-200 rounded-xl pl-3 pr-1.5 h-11 focus-within:ring-2 focus-within:ring-gray-900 focus-within:border-transparent transition-all">
                <Search className="w-4 h-4 text-gray-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Ketik judul buku atau ISBN..."
                  aria-label="Cari judul buku atau ISBN"
                  className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm text-gray-900 placeholder:text-gray-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Kosongkan kata kunci"
                    className="text-gray-400 hover:text-gray-700 min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <VoiceInputButton
                  targetRef={searchInputRef}
                  value={searchQuery}
                  onValueChange={setSearchQuery}
                  mode="replace"
                  variant="compact"
                  statusPlacement="popover"
                  label="Dikte judul buku"
                />
              </div>

              <Button
                type="button"
                onClick={() => runCatalogSearch(undefined, undefined, hasSearched)}
                disabled={!searchQuery.trim() || isSearching}
                className="min-h-[44px] sm:h-11 px-4 gap-2 shrink-0"
              >
                {isSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : hasSearched ? (
                  <RefreshCw className="w-4 h-4" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>{isSearching ? "Mencari..." : hasSearched ? "Cari Ulang" : "Cari"}</span>
              </Button>
            </div>

            {/* Optional Author Filter & Language Preference */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-center">
              <input
                type="text"
                value={searchAuthor}
                onChange={(e) => setSearchAuthor(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Filter penulis (opsional, misal: James Clear)"
                aria-label="Filter penulis opsional"
                className="flex h-10 w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent"
              />
              <div className="grid grid-cols-3 gap-1">
                {LANGUAGE_OPTIONS.map((opt) => {
                  const active = languagePref === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setLanguagePref(opt.value)}
                      disabled={isSearching}
                      aria-pressed={active}
                      className={cn(
                        "min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border",
                        active
                          ? "bg-gray-900 text-white border-gray-900"
                          : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Status / Diagnostics & Recovery Actions */}
            {statusMessage ? (
              <div
                role={statusKind === "error" ? "alert" : "status"}
                className={cn(
                  "text-xs leading-relaxed rounded-xl px-3 py-2.5 border space-y-2.5",
                  statusKind === "error"
                    ? "bg-white border-gray-300 text-gray-800"
                    : "bg-white/80 border-gray-200 text-gray-700"
                )}
              >
                <div className={cn("flex items-start gap-2", statusKind === "neutral" && "font-mono text-gray-600")}>
                  {isSearching || isSearchingWeb ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 mt-0.5 text-gray-500" />
                  ) : statusKind === "error" ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-gray-800" />
                  ) : null}
                  <span>{statusMessage}</span>
                </div>

                {hasSearched && !isSearching && (serverSources.length > 0 || browserGbStatus) && (
                  <div className="pt-2 border-t border-gray-200/80">
                    <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider font-mono mb-1.5">
                      Status sumber katalog
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {browserGbStatus && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-50 border border-gray-200 text-[11px] font-mono text-gray-600">
                          Google Books (peramban):{" "}
                          {browserGbStatus.rateLimited
                            ? "jeda kuota"
                            : `berhasil (${browserGbStatus.count})`}
                        </span>
                      )}
                      {serverSources.map((src) => (
                        <span
                          key={src.name}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-gray-50 border border-gray-200 text-[11px] font-mono text-gray-600"
                        >
                          {src.name}: {formatCatalogSourceStatus(src.status)}
                          {src.count > 0 ? ` (${src.count})` : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {hasSearched && !isSearching && candidates.length === 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-gray-200/80">
                    <button
                      type="button"
                      onClick={handleRunWebFallbackSearch}
                      disabled={isSearchingWeb || !searchQuery.trim()}
                      className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-900 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isSearchingWeb ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{isSearchingWeb ? "Menelusuri Web..." : "Cari via Web (AI)"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleTransferQueryToManual}
                      className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Gunakan ke Isi Manual</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-gray-500 leading-relaxed">
                Cari dari Google Books, Open Library, Digital Archive, Crossref, OpenAlex, dan Wikidata. Untuk kitab lokal atau berkas pribadi, gunakan{" "}
                <button
                  type="button"
                  onClick={() => onEntryModeChange("manual")}
                  className="font-semibold text-gray-900 underline hover:no-underline cursor-pointer"
                >
                  Isi Manual
                </button>
                .
              </p>
            )}
          </div>

          {/* Loading Skeleton */}
          {(isSearching || isSearchingWeb) && candidates.length === 0 && (
            <div className="space-y-2" aria-hidden="true">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-gray-200 bg-white flex items-center gap-3 animate-pulse"
                >
                  <div className="w-11 h-16 rounded-lg bg-gray-200 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-3/4 rounded bg-gray-200" />
                    <div className="h-3 w-1/2 rounded bg-gray-100" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Candidate Results */}
          {!isSearching && candidates.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-xs font-semibold text-gray-700 font-display">
                  Pilih Edisi ({candidates.length})
                </span>
                <span className="text-[11px] text-gray-400 font-mono">Ketuk untuk mengisi</span>
              </div>
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
                {candidates.map((candidate) => {
                  const isSelected = appliedCandidate?.id === candidate.id;
                  return (
                    <div
                      key={candidate.id}
                      className={cn(
                        "rounded-xl border transition-all overflow-hidden",
                        isSelected
                          ? "border-gray-900 bg-gray-50 shadow-xs"
                          : "border-gray-200 bg-white hover:border-gray-400"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectCandidate(candidate)}
                        aria-pressed={isSelected}
                        className="w-full text-left p-3 flex items-center gap-3 min-h-[76px] cursor-pointer"
                      >
                        <div className="w-11 h-16 rounded-lg bg-gray-100 border border-gray-200 overflow-hidden shrink-0 relative flex items-center justify-center">
                          {candidate.coverUrl ? (
                            <img
                              src={candidate.coverUrl}
                              alt={candidate.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover relative z-10"
                              onLoad={(e) => {
                                if (
                                  e.currentTarget.naturalWidth <= 1 ||
                                  e.currentTarget.naturalHeight <= 1
                                ) {
                                  e.currentTarget.style.display = "none";
                                }
                              }}
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          ) : null}
                          <BookIcon className="w-4 h-4 text-gray-300 absolute z-0" />
                        </div>

                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="text-sm font-semibold text-gray-900 font-display line-clamp-1">
                            {candidate.title}
                          </div>
                          <div className="text-xs text-gray-600 line-clamp-1">
                            {candidate.author || "Penulis tidak diketahui"}
                          </div>
                          <MetadataRow
                            items={[
                              candidate.totalPages > 0 ? `${candidate.totalPages} hal` : null,
                              formatLanguageLabel(candidate.language),
                              candidate.publishedYear || null,
                              candidate.isbn ? `ISBN ${candidate.isbn}` : null,
                              candidate.source,
                            ]}
                          />
                        </div>

                        <span
                          className={cn(
                            "px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 inline-flex items-center gap-1 border",
                            isSelected
                              ? "bg-gray-900 text-white border-gray-900"
                              : "bg-gray-50 text-gray-700 border-gray-200"
                          )}
                        >
                          {isSelected ? <Check className="w-3.5 h-3.5" /> : null}
                          <span>{isSelected ? "Dipilih" : "Gunakan"}</span>
                        </span>
                      </button>

                      {candidate.groundingSources && candidate.groundingSources.length > 0 && (
                        <div className="px-3 pb-2.5 pt-1.5 border-t border-gray-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
                          <span className="font-mono text-gray-400">Sumber web:</span>
                          {candidate.groundingSources.slice(0, 3).map((src, sIdx) => (
                            <a
                              key={`${candidate.id}-src-${sIdx}`}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-gray-700 hover:text-gray-900 underline max-w-[180px] truncate"
                            >
                              <span className="truncate">{src.title || src.uri}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {candidates.some((c) => c.source === "Web Search (AI)") && (
                <p className="text-[11px] text-gray-500 font-mono px-0.5">
                  Hasil AI — periksa ke sumber sebelum dijadikan pegangan.
                </p>
              )}

              {!candidates.some((c) => c.source === "Web Search (AI)") && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-gray-500">
                  <span>Kurang sesuai dengan edisi yang dicari?</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleRunWebFallbackSearch}
                      disabled={isSearchingWeb}
                      className="font-semibold text-gray-800 hover:text-gray-900 underline hover:no-underline cursor-pointer inline-flex items-center gap-1 min-h-[44px] sm:min-h-[32px]"
                    >
                      {isSearchingWeb ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                      <span>Cari via Web (AI)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleTransferQueryToManual}
                      className="font-semibold text-gray-800 hover:text-gray-900 underline hover:no-underline cursor-pointer min-h-[44px] sm:min-h-[32px]"
                    >
                      Isi Manual
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Catalog Attribution Banner */}
          {appliedCandidate && (
            <div className="px-3 py-2 rounded-xl border border-gray-200 bg-gray-50 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-600 truncate">
                  Diisi dari <strong className="text-gray-900">{appliedCandidate.source}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onEntryModeChange("catalog")}
                  className="font-semibold text-gray-900 underline hover:no-underline shrink-0 min-h-[44px] sm:min-h-[32px] px-1 cursor-pointer"
                >
                  Ganti edisi
                </button>
              </div>
              {appliedCandidate.source === "Web Search (AI)" && (
                <p className="text-[11px] font-mono text-gray-500">
                  Hasil AI — periksa ke sumber sebelum dijadikan pegangan.
                </p>
              )}
            </div>
          )}

          {/* Duplicate Alert */}
          {duplicateBook && onOpenExistingBook && (
            <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-amber-900 flex items-start sm:items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  <strong>Duplikat terdeteksi:</strong> materi serupa{" "}
                  <strong>&ldquo;{duplicateBook.title}&rdquo;</strong> sudah ada di Pustaka.
                  Menyimpan akan meminta konfirmasi terlebih dahulu.
                </span>
              </span>
              <button
                type="button"
                onClick={() => onOpenExistingBook(duplicateBook.id)}
                className="text-xs font-semibold text-gray-900 underline hover:no-underline inline-flex items-center gap-1 min-h-[44px] sm:min-h-[32px] shrink-0 cursor-pointer"
              >
                <span>Buka yang ada</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Material Type Selector */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-gray-600 block">Jenis Materi</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {MATERIAL_TYPE_OPTIONS.map((opt) => {
                const active = values.materialType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patchValues({ materialType: opt.value })}
                    className={cn(
                      "min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer border whitespace-nowrap",
                      active
                        ? "bg-gray-900 text-white border-gray-900 shadow-xs"
                        : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cover + Core Identity Split */}
          <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-4 items-start">
            {/* Cover Slot & Actions */}
            <div className="flex sm:flex-col items-center sm:items-stretch gap-3 sm:gap-2">
              <div className="w-24 sm:w-full aspect-[2/3] rounded-xl border border-gray-200 bg-gray-100 overflow-hidden relative flex flex-col items-center justify-center text-center shrink-0">
                {values.coverUrl.trim() && coverStatus !== "error" ? (
                  <img
                    key={values.coverUrl.trim()}
                    src={values.coverUrl.trim()}
                    alt={values.title.trim() || "Pratinjau sampul materi"}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth <= 1 || img.naturalHeight <= 1) {
                        onCoverStatusChange("error");
                      } else {
                        onCoverStatusChange("loaded");
                      }
                    }}
                    onError={() => onCoverStatusChange("error")}
                    className={cn(
                      "absolute inset-0 w-full h-full object-cover z-10 transition-opacity duration-200",
                      coverStatus === "loaded" ? "opacity-100" : "opacity-0"
                    )}
                  />
                ) : null}

                <div className="p-2 flex flex-col items-center justify-center text-gray-400 z-0">
                  {isCompressingCover || coverStatus === "loading" ? (
                    <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
                  ) : coverStatus === "error" ? (
                    <>
                      <AlertCircle className="w-5 h-5 text-gray-600 mb-1" />
                      <span className="text-[10px] font-mono text-gray-600">Tidak valid</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-5 h-5 text-gray-300 mb-1" />
                      <span className="text-[10px] font-mono text-gray-400">Sampul</span>
                    </>
                  )}
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleLocalCoverUpload}
                className="hidden"
                aria-label="Unggah berkas gambar sampul"
              />

              <div className="flex flex-col gap-1.5 flex-1 w-full">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCompressingCover}
                  className="min-h-[44px] sm:min-h-[34px] w-full px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Unggah gambar sampul dari perangkat"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Unggah</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCoverUrlInput((prev) => !prev)}
                  aria-expanded={showCoverUrlInput}
                  className={cn(
                    "min-h-[44px] sm:min-h-[34px] w-full px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer",
                    showCoverUrlInput
                      ? "bg-gray-900 text-white border-gray-900"
                      : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                  )}
                  title="Tempel tautan gambar sampul"
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Tautan URL</span>
                </button>
                {values.coverUrl.trim() ? (
                  <button
                    type="button"
                    onClick={() => {
                      patchValues({ coverUrl: "" });
                      setCoverUploadError("");
                    }}
                    className="min-h-[44px] sm:min-h-[32px] w-full px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-600 hover:text-gray-900 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3 shrink-0" />
                    <span>Hapus Sampul</span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Identity Fields */}
            <div className="space-y-3 min-w-0">
              <div className="space-y-1.5">
                <label htmlFor={titleId} className="text-sm font-medium text-gray-700">
                  Judul Materi <span className="text-gray-500">*</span>
                </label>
                <input
                  id={titleId}
                  type="text"
                  value={values.title}
                  onChange={(e) => {
                    patchValues({ title: e.target.value });
                    if (e.target.value.trim()) onClearError("title");
                  }}
                  placeholder={
                    values.materialType === "article"
                      ? "Contoh: Epistemologi Ilmu dalam Islam"
                      : values.materialType === "kitab"
                      ? "Contoh: Ihya Ulumuddin Jilid 1"
                      : "Contoh: Atomic Habits"
                  }
                  aria-invalid={Boolean(errors.title)}
                  className={cn(
                    "flex h-11 w-full rounded-xl border bg-white px-3 py-2 text-sm text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent",
                    errors.title ? "border-gray-900" : "border-gray-200"
                  )}
                />
                {errors.title && (
                  <p className="text-xs text-gray-800 flex items-center gap-1.5 font-medium">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errors.title}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={authorId} className="text-sm font-medium text-gray-700">
                  Penulis <span className="text-xs font-normal text-gray-400">(Opsional)</span>
                </label>
                <input
                  id={authorId}
                  list={authors.length > 0 ? authorListId : undefined}
                  type="text"
                  value={values.authorName}
                  onChange={(e) => patchValues({ authorName: e.target.value })}
                  placeholder="Contoh: James Clear / Al-Ghazali"
                  className="flex h-11 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent"
                />
                {authors.length > 0 && (
                  <datalist id={authorListId}>
                    {authors.map((a) => (
                      <option key={a.id} value={a.name} />
                    ))}
                  </datalist>
                )}
              </div>

              {isBookOrKitab ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <div className="space-y-1.5 min-w-0">
                    <label htmlFor={pagesId} className="text-sm font-medium text-gray-700">
                      Total Halaman <span className="text-xs font-normal text-gray-400">(Opsional)</span>
                    </label>
                    <input
                      id={pagesId}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      value={values.totalPages}
                      onChange={(e) => {
                        patchValues({ totalPages: e.target.value });
                        onClearError("totalPages");
                        onClearError("initialProgress");
                      }}
                      placeholder="Contoh: 320"
                      aria-invalid={Boolean(errors.totalPages)}
                      className={cn(
                        "flex h-11 w-full rounded-xl border bg-white px-3 py-2 text-sm font-mono tabular-nums text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent",
                        errors.totalPages ? "border-gray-900" : "border-gray-200"
                      )}
                    />
                    {errors.totalPages && (
                      <p className="text-xs text-gray-800">{errors.totalPages}</p>
                    )}
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={isbnId} className="text-sm font-medium text-gray-700">
                        ISBN <span className="text-xs font-normal text-gray-400">(Opsional)</span>
                      </label>
                      {values.isbn.replace(/[^0-9Xx]/g, "").length >= 10 && (
                        <button
                          type="button"
                          onClick={handleLookupIsbnFromManual}
                          className="text-[11px] font-semibold text-gray-700 hover:text-gray-900 underline cursor-pointer"
                        >
                          Lengkapi data
                        </button>
                      )}
                    </div>
                    <input
                      id={isbnId}
                      type="text"
                      inputMode="numeric"
                      value={values.isbn}
                      onChange={(e) => patchValues({ isbn: e.target.value })}
                      placeholder="978..."
                      className="flex h-11 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 min-w-0">
                  <div className="space-y-1.5 min-w-0">
                    <label htmlFor={sourceUrlId} className="text-sm font-medium text-gray-700">
                      Tautan / DOI <span className="text-xs font-normal text-gray-400">(Opsional)</span>
                    </label>
                    <div className="flex gap-2 items-stretch min-w-0">
                      <input
                        id={sourceUrlId}
                        type="text"
                        value={values.sourceUrl}
                        onChange={(e) => {
                          patchValues({ sourceUrl: e.target.value });
                          onClearError("sourceUrl");
                        }}
                        placeholder="https://... atau 10.1038/..."
                        aria-invalid={Boolean(errors.sourceUrl)}
                        className={cn(
                          "flex-1 min-w-0 h-11 rounded-xl border bg-white px-3 py-2 text-sm text-gray-900 shadow-xs transition-colors scroll-mt-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent",
                          errors.sourceUrl ? "border-gray-900" : "border-gray-200"
                        )}
                      />
                      <button
                        type="button"
                        onClick={handleFetchUrlMetadata}
                        disabled={!values.sourceUrl.trim() || isFetchingUrlMeta}
                        className="min-h-[44px] px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-900 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isFetchingUrlMeta ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isFetchingUrlMeta ? "Mengambil..." : "Ambil Info"}</span>
                      </button>
                    </div>
                    {errors.sourceUrl && (
                      <p className="text-xs text-gray-800 flex items-center gap-1.5 font-medium">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{errors.sourceUrl}</span>
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5 sm:max-w-[180px] min-w-0">
                    <label htmlFor={pagesId} className="text-sm font-medium text-gray-700">
                      Total Halaman <span className="text-xs font-normal text-gray-400">(Opsional)</span>
                    </label>
                    <input
                      id={pagesId}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      value={values.totalPages}
                      onChange={(e) => {
                        patchValues({ totalPages: e.target.value });
                        onClearError("totalPages");
                        onClearError("initialProgress");
                      }}
                      placeholder="Contoh: 24"
                      aria-invalid={Boolean(errors.totalPages)}
                      className={cn(
                        "flex h-11 w-full rounded-xl border bg-white px-3 py-2 text-sm font-mono tabular-nums text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent",
                        errors.totalPages ? "border-gray-900" : "border-gray-200"
                      )}
                    />
                    {errors.totalPages && (
                      <p className="text-xs text-gray-800">{errors.totalPages}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Inline Cover URL Editor & Broken Cover Warning */}
          {showCoverUrlInput && (
            <div className="p-3 rounded-xl border border-gray-200 bg-gray-50 space-y-1.5">
              <label htmlFor={coverUrlId} className="text-xs font-medium text-gray-700 block">
                URL Gambar Sampul (https://...)
              </label>
              <input
                id={coverUrlId}
                type="text"
                value={values.coverUrl.startsWith("data:") ? "" : values.coverUrl}
                onChange={(e) => patchValues({ coverUrl: e.target.value })}
                placeholder="https://contoh.com/sampul.jpg"
                className="flex h-10 w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent"
              />
            </div>
          )}

          {(coverUploadError || (coverStatus === "error" && values.coverUrl.trim())) && (
            <div className="p-2.5 rounded-xl border border-gray-300 bg-gray-50 flex items-center justify-between gap-2 text-xs text-gray-800">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {coverUploadError ||
                    "Gambar sampul tidak dapat dimuat (rusak / 1×1) dan tidak akan disimpan."}
                </span>
              </span>
              {values.coverUrl.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    patchValues({ coverUrl: "" });
                    setCoverUploadError("");
                  }}
                  className="font-semibold underline hover:no-underline shrink-0 cursor-pointer"
                >
                  Hapus
                </button>
              )}
            </div>
          )}

          {/* Reading Context Section */}
          <div className="space-y-4 pt-4 border-t border-gray-100">
            {mode === "create" && (
              <>
                <div className="space-y-2">
                  <span className="text-sm font-medium text-gray-700 block">Status Bacaan</span>
                  <div className="flex flex-wrap gap-1.5">
                    {ADD_STATUS_OPTIONS.map((opt) => {
                      const active = values.status === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            patchValues({ status: opt.value });
                            onClearError("initialProgress");
                          }}
                          aria-pressed={active}
                          className={cn(
                            "min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer border",
                            active
                              ? "bg-gray-900 text-white border-gray-900 shadow-xs"
                              : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {values.status === "reading" && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={progressId} className="text-sm font-medium text-gray-700">
                        Halaman Saat Ini{" "}
                        <span className="text-xs font-normal text-gray-400">(Opsional)</span>
                      </label>
                      {previewPct !== null && (
                        <span className="text-xs font-mono tabular-nums text-gray-500">
                          {previewPct}% selesai
                        </span>
                      )}
                    </div>
                    <input
                      id={progressId}
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={values.initialProgress}
                      onChange={(e) => {
                        patchValues({ initialProgress: e.target.value });
                        onClearError("initialProgress");
                      }}
                      placeholder="Contoh: 42"
                      aria-invalid={Boolean(errors.initialProgress)}
                      className={cn(
                        "flex h-11 w-full rounded-xl border bg-white px-3 py-2 text-sm font-mono tabular-nums text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent",
                        errors.initialProgress ? "border-gray-900" : "border-gray-200"
                      )}
                    />
                    {errors.initialProgress && (
                      <p className="text-xs text-gray-800 flex items-center gap-1.5 font-medium">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{errors.initialProgress}</span>
                      </p>
                    )}
                  </div>
                )}

                {values.status === "finished" && !values.totalPages.trim() && (
                  <p className="text-xs text-gray-500 font-mono">
                    Isi Total Halaman di atas agar progres otomatis tercatat 100%.
                  </p>
                )}
              </>
            )}

            <CategoryPickerField
              categories={categories}
              selectedCategoryId={values.selectedCategoryId}
              onSelectedCategoryIdChange={(id) => patchValues({ selectedCategoryId: id })}
              isCreatingCategory={values.isCreatingCategory}
              onIsCreatingCategoryChange={(creating) =>
                patchValues({ isCreatingCategory: creating })
              }
              newCategoryName={values.newCategoryName}
              onNewCategoryNameChange={(name) => patchValues({ newCategoryName: name })}
              onQuickCreateCategory={onQuickCreateCategory}
            />
          </div>
        </div>
      )}

      {/* Editor Mode Scan untuk foto sampul dari HP */}
      <ScanCoverEditor
        open={scanEditorOpen}
        file={scanFile}
        onUseScan={handleUseScannedCover}
        onUseOriginal={() => void handleUseOriginalCover()}
        onClose={() => {
          setScanEditorOpen(false);
          setScanFile(null);
        }}
      />
    </div>
  );
}
