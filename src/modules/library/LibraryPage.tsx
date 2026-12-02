import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Book,
  BookOpen,
  Bookmark,
  CheckCircle2,
  Flame,
  PenTool,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  MaterialFormBody,
  createInitialMaterialFormValues,
  type CoverLoadStatus,
  type MaterialEntryMode,
  type MaterialFormValues,
} from "../../components/library/MaterialFormBody";
import { Button } from "../../components/ui/Button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { MetadataRow } from "../../components/ui/MetadataRow";
import { PageHeader } from "../../components/ui/PageHeader";
import { useLibraryStore } from "../../store/libraryStore";
import { useToastStore } from "../../store/toastStore";
import { BookStatus } from "../../types";
import {
  findAllDuplicateBooks,
  findDuplicateBook,
  getMaterialTypeLabel,
  resolveInitialBookProgress,
  resolveMaterialCoverForSave,
  validateMaterialForm,
  type MaterialFormValidationErrors,
} from "../../utils/bookMetadata";
import { cn } from "../../utils/cn";
import { resolveAuthorId, resolveCategoryId } from "../../utils/libraryPersistence";

export function LibraryPage() {
  const navigate = useNavigate();
  const addToast = useToastStore((state) => state.addToast);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<MaterialEntryMode>("catalog");
  const [formValues, setFormValues] = useState<MaterialFormValues>(() =>
    createInitialMaterialFormValues()
  );
  const [formErrors, setFormErrors] = useState<MaterialFormValidationErrors>({});
  const [coverStatus, setCoverStatus] = useState<CoverLoadStatus>("idle");

  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<BookStatus | "all">("all");
  // Dialog konfirmasi duplikat: menyimpan nilai openAfterSave yang diminta
  // saat pengguna menekan Simpan / Simpan & Buka.
  const [duplicateDialog, setDuplicateDialog] = useState<{ openAfterSave: boolean } | null>(null);

  const books = useLibraryStore((state) => state.books);
  const authors = useLibraryStore((state) => state.authors);
  const categories = useLibraryStore((state) => state.categories);
  const addBook = useLibraryStore((state) => state.addBook);
  const addAuthor = useLibraryStore((state) => state.addAuthor);
  const addCategory = useLibraryStore((state) => state.addCategory);
  const addReadingLog = useLibraryStore((state) => state.addReadingLog);

  const duplicateBook = useMemo(() => {
    if (!isAddOpen) return null;
    return findDuplicateBook(books, authors, {
      title: formValues.title,
      authorName: formValues.authorName,
      isbn: formValues.isbn,
    });
  }, [isAddOpen, books, authors, formValues.title, formValues.authorName, formValues.isbn]);

  // Pratinjau non-destruktif: kelompok buku yang sudah tersimpan dan
  // kemungkinan duplikat satu sama lain. Tidak menghapus atau menggabungkan
  // apa pun; penggabungan memerlukan persetujuan terpisah.
  const duplicateGroups = useMemo(
    () => findAllDuplicateBooks(books, authors),
    [books, authors]
  );
  const duplicateGroupCount = duplicateGroups.reduce((sum, g) => sum + g.length, 0);

  const resetAddForm = () => {
    setEntryMode("catalog");
    setFormValues(createInitialMaterialFormValues());
    setFormErrors({});
    setCoverStatus("idle");
  };

  const handleClearError = (field: keyof MaterialFormValidationErrors) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleQuickCreateCategory = () => {
    const trimmed = formValues.newCategoryName.trim();
    if (!trimmed) return;
    const existing = categories.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    const resolvedId = existing ? existing.id : addCategory(trimmed);
    setFormValues((prev) => ({
      ...prev,
      selectedCategoryId: resolvedId,
      isCreatingCategory: false,
      newCategoryName: "",
    }));
  };

  const saveMaterial = (openAfterSave: boolean, allowDuplicate = false) => {
    const validation = validateMaterialForm({
      title: formValues.title,
      totalPages: formValues.totalPages,
      status: formValues.status,
      initialProgress: formValues.initialProgress,
      sourceUrl: formValues.sourceUrl,
    });

    if (!validation.valid) {
      setFormErrors(validation.errors);
      if (entryMode !== "manual") {
        setEntryMode("manual");
      }
      requestAnimationFrame(() => {
        const firstInvalid = document.querySelector<HTMLElement>(
          '[role="dialog"] [aria-invalid="true"]'
        );
        firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
        firstInvalid?.focus({ preventScroll: true });
      });
      return;
    }

    // M-1: cegah penyimpanan duplikat tanpa pemberitahuan. Pemeriksaan ini
    // adalah satu-satunya pintu simpan untuk alur katalog maupun manual.
    if (!allowDuplicate && duplicateBook) {
      setDuplicateDialog({ openAfterSave });
      return;
    }

    const authorId = resolveAuthorId(formValues.authorName, authors, addAuthor);
    const resolvedCategoryId = resolveCategoryId(
      {
        selectedCategoryId: formValues.selectedCategoryId,
        isCreatingCategory: formValues.isCreatingCategory,
        newCategoryName: formValues.newCategoryName,
      },
      categories,
      addCategory
    );

    const parsedPages = formValues.totalPages.trim()
      ? parseInt(formValues.totalPages.trim(), 10)
      : NaN;
    const validTotalPages = !isNaN(parsedPages) && parsedPages > 0 ? parsedPages : undefined;
    const computedProgress = resolveInitialBookProgress(
      formValues.status,
      formValues.initialProgress,
      validTotalPages
    );

    const isBookOrKitab =
      formValues.materialType === "book" || formValues.materialType === "kitab";
    const cleanTitle = formValues.title.trim();

    const createdBookId = addBook({
      title: cleanTitle,
      authorId,
      categoryId: resolvedCategoryId,
      materialType: formValues.materialType,
      isbn: isBookOrKitab ? formValues.isbn.trim() || undefined : undefined,
      sourceUrl: !isBookOrKitab ? formValues.sourceUrl.trim() || undefined : undefined,
      status: formValues.status,
      progress: computedProgress,
      totalPages: validTotalPages,
      coverImage: resolveMaterialCoverForSave(formValues.coverUrl, coverStatus),
    });

    if (computedProgress > 0 && formValues.status === "reading") {
      addReadingLog({
        bookId: createdBookId,
        date: Date.now(),
        pagesRead: computedProgress,
        startPage: 0,
        endPage: computedProgress,
        notes: "Progres awal saat menambahkan materi",
      });
    }

    addToast({ type: "success", message: `"${cleanTitle}" berhasil ditambahkan ke Pustaka.` });
    resetAddForm();
    setIsAddOpen(false);

    if (openAfterSave) {
      navigate(`/library/${createdBookId}`);
    }
  };

  const handleAddBookSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const shouldOpen = submitter?.dataset?.action === "save-and-open";
    saveMaterial(shouldOpen);
  };

  const getAuthorName = (authorId: string | null) => {
    if (!authorId) return "Penulis Tidak Diketahui";
    return authors.find((a) => a.id === authorId)?.name || "Penulis Tidak Diketahui";
  };

  const getCategoryName = (categoryId: string | null) => {
    if (!categoryId) return null;
    return categories.find((c) => c.id === categoryId)?.name || null;
  };

  const filteredBooks = useMemo(() => {
    return books.filter((book) => {
      const matchesSearch =
        book.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        getAuthorName(book.authorId).toLowerCase().includes(searchQuery.toLowerCase());

      const matchesTab = activeTab === "all" || book.status === activeTab;

      return matchesSearch && matchesTab;
    });
  }, [books, searchQuery, activeTab, authors]);

  const tabs: { id: BookStatus | "all"; label: string; icon: any }[] = [
    { id: "all", label: "Semua", icon: Book },
    { id: "reading", label: "Sedang Dibaca", icon: BookOpen },
    { id: "owned", label: "Dimiliki", icon: Bookmark },
    { id: "wishlist", label: "Daftar Ingin", icon: Flame },
    { id: "finished", label: "Selesai", icon: CheckCircle2 },
    { id: "summarized", label: "Dirangkum", icon: PenTool },
  ];

  const getStatusLabel = (bookStatus: BookStatus) => {
    switch (bookStatus) {
      case "reading":
        return "Sedang Dibaca";
      case "finished":
        return "Selesai";
      case "wishlist":
        return "Daftar Ingin";
      case "summarized":
        return "Dirangkum";
      case "connected":
        return "Terhubung";
      case "applied":
        return "Diterapkan";
      case "published":
        return "Dipublikasikan";
      default:
        return "Dimiliki";
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 w-full min-w-0 pb-12">
      <PageHeader
        title="Pustaka"
        description="Kelola koleksi buku, artikel, dan referensi Anda untuk membangun basis pengetahuan terhubung."
        actions={
          <Button className="w-full sm:w-auto gap-2" onClick={() => setIsAddOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Tambah Materi</span>
          </Button>
        }
      />

      {duplicateGroups.length > 0 && (
        <div className="flex items-start gap-3 p-3 rounded-2xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            Terdeteksi {duplicateGroups.length} kelompok kemungkinan duplikat (
            {duplicateGroupCount} buku) di Pustaka Anda. Data tidak diubah atau digabungkan
            otomatis — periksa daftar dan putuskan sendiri buku mana yang dipertahankan.
          </p>
        </div>
      )}

      <div className="space-y-3 border-b border-gray-200 pb-4">
        <div className="flex items-center gap-3 bg-white border border-gray-200 rounded-xl pl-3 pr-1 h-11 w-full focus-within:ring-2 focus-within:ring-gray-900 focus-within:border-transparent transition-all">
          <Search className="w-4 h-4 text-gray-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul buku, penulis..."
            className="bg-transparent border-none outline-none text-sm w-full text-gray-900 placeholder:text-gray-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Hapus pencarian"
              className="text-gray-400 hover:text-gray-700 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-2 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Horizontal Mobile-Optimized Scrollable Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full no-scrollbar py-1 scroll-smooth -mx-4 px-4 sm:mx-0 sm:px-0">
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "flex items-center gap-2 px-3.5 min-h-[44px] sm:min-h-0 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer",
                activeTab === tab.id
                  ? "bg-gray-900 text-white shadow-sm font-semibold"
                  : "bg-white border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 active:bg-gray-100"
              )}
            >
              <tab.icon
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  activeTab === tab.id ? "text-gray-300" : "text-gray-400"
                )}
              />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6">
        {books.length === 0 ? (
          <EmptyState
            icon={Book}
            title="Pustaka Anda masih kosong"
            description="Tambahkan buku atau materi bacaan untuk mulai merangkum dan menautkan gagasan."
            action={
              <Button onClick={() => setIsAddOpen(true)} className="gap-2 w-full sm:w-auto">
                <Plus className="w-4 h-4" />
                Tambah Buku Pertama
              </Button>
            }
          />
        ) : filteredBooks.length === 0 ? (
          <EmptyState
            compact
            icon={Search}
            title="Materi tidak ditemukan"
            description="Tidak ada materi yang sesuai dengan kata kunci atau filter status saat ini."
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
            {filteredBooks.map((book) => {
              const progressPct =
                book.totalPages && book.totalPages > 0
                  ? Math.min(100, Math.round((book.progress / book.totalPages) * 100))
                  : 0;
              const categoryName = getCategoryName(book.categoryId);

              return (
                <div
                  key={book.id}
                  onClick={() => navigate(`/library/${book.id}`)}
                  className="group flex flex-col gap-2.5 cursor-pointer"
                >
                  <div className="aspect-[2/3] w-full bg-gray-100 rounded-2xl border border-gray-200 flex flex-col items-center justify-center text-center transition-all group-hover:border-gray-300 group-hover:shadow-sm relative overflow-hidden">
                    {book.coverImage && (
                      <img
                        src={book.coverImage}
                        alt={book.title}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 z-10"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    )}
                    <div className="p-3 flex flex-col items-center justify-center h-full z-0">
                      <Book className="w-8 h-8 text-gray-300 mb-2" />
                      <span className="text-xs font-semibold text-gray-600 line-clamp-2">
                        {book.title}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-semibold text-xs sm:text-sm text-gray-900 line-clamp-1 group-hover:text-gray-600 transition-colors font-display">
                      {book.title}
                    </h3>
                    <p className="text-xs text-gray-500 line-clamp-1">
                      {getAuthorName(book.authorId)}
                    </p>
                    <MetadataRow
                      items={[
                        getStatusLabel(book.status),
                        book.materialType && book.materialType !== "book"
                          ? getMaterialTypeLabel(book.materialType)
                          : null,
                        categoryName,
                        book.totalPages && book.totalPages > 0 ? `${progressPct}%` : null,
                        book.totalPages && book.totalPages > 0 && book.isEstimatedPages
                          ? "perkiraan"
                          : null,
                      ]}
                    />
                    {book.totalPages && book.totalPages > 0 ? (
                      <div className="pt-1">
                        <div className="h-1 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gray-900 rounded-full transition-all"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Dialog
        open={isAddOpen}
        onOpenChange={(open) => {
          setIsAddOpen(open);
          if (!open) resetAddForm();
        }}
        maxWidthClass="max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Tambah Materi Baru</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
          onSubmit={handleAddBookSubmit}
        >
          <DialogContent className="space-y-4">
            <MaterialFormBody
              mode="create"
              entryMode={entryMode}
              onEntryModeChange={setEntryMode}
              values={formValues}
              onChange={setFormValues}
              errors={formErrors}
              onClearError={handleClearError}
              coverStatus={coverStatus}
              onCoverStatusChange={setCoverStatus}
              authors={authors}
              categories={categories}
              onQuickCreateCategory={handleQuickCreateCategory}
              duplicateBook={duplicateBook}
              onOpenExistingBook={(bookId) => {
                setIsAddOpen(false);
                navigate(`/library/${bookId}`);
              }}
              resetKey={isAddOpen}
            />
          </DialogContent>
          <DialogFooter className="sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                resetAddForm();
                setIsAddOpen(false);
              }}
              className="w-full sm:w-auto min-h-[44px]"
            >
              Batal
            </Button>
            <div className="grid grid-cols-2 sm:flex sm:flex-row gap-2 w-full sm:w-auto">
              <Button
                type="submit"
                variant="outline"
                data-action="save"
                className="w-full sm:w-auto min-h-[44px] bg-white"
              >
                Simpan
              </Button>
              <Button
                type="submit"
                data-action="save-and-open"
                className="w-full sm:w-auto min-h-[44px] whitespace-nowrap"
              >
                Simpan & Buka
              </Button>
            </div>
          </DialogFooter>
        </form>
      </Dialog>

      {/* M-1: Dialog konfirmasi duplikat */}
      <Dialog
        open={duplicateDialog !== null}
        onOpenChange={(open) => {
          if (!open) setDuplicateDialog(null);
        }}
        maxWidthClass="max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Duplikat terdeteksi</DialogTitle>
        </DialogHeader>
        <DialogContent className="space-y-3">
          {duplicateBook && (
            <>
              <p className="text-sm text-gray-600 leading-relaxed">
                Materi serupa <strong className="text-gray-900">&ldquo;{duplicateBook.title}&rdquo;</strong>{" "}
                sudah ada di Pustaka. Menyimpan lagi akan membuat dua salinan yang sama.
              </p>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs space-y-1">
                <p className="font-semibold text-gray-900">Yang sudah ada</p>
                <p className="text-gray-600">
                  {duplicateBook.title} — {getAuthorName(duplicateBook.authorId)}
                </p>
                <p className="font-mono text-gray-500">
                  {duplicateBook.isbn ? `ISBN ${duplicateBook.isbn}` : "Tanpa ISBN"}
                  {duplicateBook.totalPages ? ` · ${duplicateBook.totalPages} hal` : ""}
                  {` · ${getStatusLabel(duplicateBook.status)}`}
                </p>
                <p className="font-semibold text-gray-900 pt-2">Yang akan disimpan</p>
                <p className="text-gray-600">
                  {formValues.title.trim()} — {formValues.authorName.trim() || "Penulis tidak diketahui"}
                </p>
                <p className="font-mono text-gray-500">
                  {formValues.isbn.trim() ? `ISBN ${formValues.isbn.trim()}` : "Tanpa ISBN"}
                  {formValues.totalPages.trim() ? ` · ${formValues.totalPages.trim()} hal` : ""}
                </p>
                {duplicateBook.isbn &&
                  formValues.isbn.trim() &&
                  duplicateBook.isbn.replace(/[^0-9Xx]/g, "").toUpperCase() !==
                    formValues.isbn.trim().replace(/[^0-9Xx]/g, "").toUpperCase() && (
                    <p className="text-gray-600 pt-1">
                      ISBN berbeda — kemungkinan ini edisi yang berbeda.
                    </p>
                  )}
              </div>
            </>
          )}
        </DialogContent>
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setDuplicateDialog(null)}
            className="w-full sm:w-auto min-h-[44px]"
          >
            Batal
          </Button>
          <div className="grid grid-cols-1 sm:flex sm:flex-row gap-2 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!duplicateBook) return;
                const existingId = duplicateBook.id;
                setDuplicateDialog(null);
                resetAddForm();
                setIsAddOpen(false);
                navigate(`/library/${existingId}`);
              }}
              className="w-full sm:w-auto min-h-[44px] bg-white"
            >
              Buka yang Ada
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!duplicateDialog) return;
                const openAfterSave = duplicateDialog.openAfterSave;
                setDuplicateDialog(null);
                saveMaterial(openAfterSave, true);
              }}
              className="w-full sm:w-auto min-h-[44px] whitespace-nowrap"
            >
              Simpan sebagai Edisi Berbeda
            </Button>
          </div>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
