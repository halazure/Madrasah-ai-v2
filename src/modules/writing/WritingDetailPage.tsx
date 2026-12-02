import { fetchAiWithRetry, prepareSuggestTagsPayload } from '../../lib/api';
import { shouldSyncEditorFromStore } from "../../utils/editorSync";
import { buildMarkdownWithFrontmatter } from "../../utils/writingExport";
import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { VoiceInputButton } from "../../components/ui/VoiceInputButton";
import { ArrowLeft, Save, Trash2, ChevronDown, Sparkles, Check, Download, Copy, Printer, Share2, Globe, BookOpen, Loader2 } from "lucide-react";
import * as LucideIcons from "lucide-react";
import { saveAs } from "file-saver";
import { ContextualSidebar } from "../../components/writing/ContextualSidebar";
import { useWritingStore } from "../../store/writingStore";
import { useNotesStore } from "../../store/notesStore";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { MetadataRow } from "../../components/ui/MetadataRow";
import { WritingStatus } from "../../types";
import { useToastStore } from "../../store/toastStore";
import { autoLinkSingleEntity } from "../../utils/autoLinker";
import { PublishWebhookModal } from "../../components/publishing/PublishWebhookModal";
import { ExportLiteraryModal } from "../../components/publishing/ExportLiteraryModal";

const WRITING_PIPELINE: { id: WritingStatus; label: string }[] = [
  { id: 'idea', label: 'Ide' },
  { id: 'outline', label: 'Kerangka' },
  { id: 'draft', label: 'Draf' },
  { id: 'editing', label: 'Penyuntingan' },
  { id: 'review', label: 'Ulasan' },
  { id: 'published', label: 'Diterbitkan' }
];

export function WritingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const drafts = useWritingStore(state => state.drafts);
  const updateDraft = useWritingStore(state => state.updateDraft);
  const deleteDraft = useWritingStore(state => state.deleteDraft);
  const addToast = useToastStore(state => state.addToast);
  const updateToast = useToastStore(state => state.updateToast);
  
  const draft = drafts.find(d => d.id === id);
  
  const [title, setTitle] = useState(draft?.title || "");
  const [content, setContent] = useState(draft?.content || "");
  const [status, setStatus] = useState<WritingStatus>(draft?.status || 'idea');
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // M-4: pelacak perubahan belum tersimpan (pola yang sama dengan editor catatan).
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyRef = useRef(false);
  const lastSyncedDraftIdRef = useRef<string | null>(null);
  const [isLeaveDialogOpen, setIsLeaveDialogOpen] = useState(false);
  const markDirty = () => {
    if (!isDirtyRef.current) {
      isDirtyRef.current = true;
      setIsDirty(true);
    }
  };
  const clearDirty = () => {
    isDirtyRef.current = false;
    setIsDirty(false);
  };
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isPublishWebhookOpen, setIsPublishWebhookOpen] = useState(false);
  const [isLiteraryExportOpen, setIsLiteraryExportOpen] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<{ tags: string[], icon: string } | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);

  const addTag = useNotesStore(state => state.addTag);
  const notes = useNotesStore(state => state.notes);

  // M-4: sinkronisasi store -> draf dijaga; penulisan latar belakang
  // (mis. indexDraft embedding) tidak boleh menimpa ketikan belum tersimpan.
  useEffect(() => {
    if (!draft) return;
    if (
      !shouldSyncEditorFromStore({
        currentId: draft.id,
        lastSyncedId: lastSyncedDraftIdRef.current,
        isDirty: isDirtyRef.current,
      })
    ) {
      return;
    }
    lastSyncedDraftIdRef.current = draft.id;
    setTitle(draft.title);
    setContent(draft.content);
    setStatus(draft.status as WritingStatus);
    clearDirty();
  }, [draft]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [title, content, status, draft?.id]);

  // M-4: peringatkan bila pengguna menutup/memuah ulang tab dengan
  // perubahan belum tersimpan.
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // W-1: SEMUA hook harus berada di atas early return `if (!draft)`.
  // Sebelumnya useEffect klik-di-luar berada di bawah early return, sehingga
  // pada load penuh (draft belum terhidrasi -> 48 hook, lalu draft ada ->
  // 49 hook) React melempar "Rendered more hooks than during the previous
  // render" (di production tampil sebagai minified error #310) dan halaman
  // editor crash. Navigasi SPA tidak crash karena draft sudah ada sejak
  // render pertama sehingga jumlah hook stabil.
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setIsExportMenuOpen(false);
      }
    };
    if (isExportMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isExportMenuOpen]);

  if (!draft) {
    return (
      <div className="flex flex-col items-center justify-center h-full space-y-4 py-20 text-center">
        <h2 className="text-xl font-semibold text-gray-900 font-display">Draf tidak ditemukan</h2>
        <Button variant="outline" onClick={() => navigate("/writing")}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Kembali ke Penulisan
        </Button>
      </div>
    );
  }

  const handleSave = async () => {
    // W-2: simpan nilai yang sedang tampil di layar (nilai DOM via ref,
    // fallback ke state bila kolom tidak dirender) dan tunggu flush persist
    // (IndexedDB) commit SEBELUM membersihkan penanda kotor. Tanpa await
    // ini, status "Tersimpan" tampil padahal tulis asinkron belum tentu
    // mendarat — reload segera setelah simpan dapat membaca snapshot lama.
    const nextTitle = titleRef.current?.value ?? title;
    const nextContent = contentRef.current?.value ?? content;
    setIsSaving(true);
    try {
      await updateDraft(draft.id, { title: nextTitle, content: nextContent, status });
    } catch (err) {
      console.error('Gagal menyimpan draf:', err);
      addToast({ type: 'error', message: 'Gagal menyimpan draf. Perubahan belum tersimpan — coba lagi.' });
      setIsSaving(false);
      return;
    }

    // Auto-link any detected entities in draft
    try {
      autoLinkSingleEntity(draft.id, `${nextTitle}\n${nextContent}`, 'writing', nextTitle || 'Draf');
    } catch (e) {
      console.warn('Draft auto-link warning:', e);
    }

    // Index untuk pencarian semantik — SETELAH simpan commit, agar tulis
    // embedding yang mendarat detik kemudian mengantre di belakang simpan.
    useWritingStore.getState().indexDraft(draft.id);
    clearDirty();

    setTimeout(() => setIsSaving(false), 500);
  };

  const handleAnalyzeContent = async () => {
    setIsAnalyzing(true);
    setAiSuggestions(null);
    const toastId = addToast({ type: 'loading', message: 'AI sedang menganalisis draf tulisan...' });

    try {
      const res = await fetchAiWithRetry("/api/ai/suggest-tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prepareSuggestTagsPayload(title + "\n\n" + content, notes)),
      });
      const data = await res.json();
      if (res.ok && (data.tags || data.icon)) {
        setAiSuggestions({
          tags: data.tags || [],
          icon: data.icon || "PenTool"
        });
        updateToast(toastId, { type: 'success', message: 'Analisis AI selesai.' });
      } else {
        updateToast(toastId, { type: 'error', message: data.error || "Gagal menganalisis draf tulisan dengan AI." });
      }
    } catch (err: any) {
      console.error("Analysis failed:", err);
      updateToast(toastId, { type: 'error', message: "Gagal menghubungkan ke layanan AI." });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const approveSuggestions = () => {
    if (!aiSuggestions) return;
    
    updateDraft(draft.id, { 
      icon: aiSuggestions.icon,
      tags: [...(draft.tags || []), ...aiSuggestions.tags]
    });
    setAiSuggestions(null);
  };

  const discardSuggestions = () => {
    setAiSuggestions(null);
  };

  const handleDelete = async () => {
    // W-2 (keluarga yang sama): tunggu hapus commit sebelum pindah halaman.
    try {
      await deleteDraft(draft.id);
    } catch (err) {
      console.error('Gagal menghapus draf:', err);
    }
    navigate("/writing");
  };

  // WS-F: builder diekstrak ke src/utils/writingExport.ts (teruji unit).
  const generateMarkdownWithFrontmatter = () =>
    buildMarkdownWithFrontmatter({
      title: title || draft.title,
      content,
      status,
      tags: draft.tags,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    });

  const handleCopyMarkdown = async () => {
    try {
      const md = generateMarkdownWithFrontmatter();
      await navigator.clipboard.writeText(md);
      addToast({ type: 'success', message: 'Markdown beserta frontmatter berhasil disalin ke clipboard.' });
      setIsExportMenuOpen(false);
    } catch (err) {
      console.error('Failed to copy markdown:', err);
      addToast({ type: 'error', message: 'Gagal menyalin markdown ke clipboard.' });
    }
  };

  const handleDownloadMarkdown = () => {
    try {
      const md = generateMarkdownWithFrontmatter();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const safeTitle = (title.trim() || draft.title.trim() || 'draf-tulisan')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'draf-tulisan';
      saveAs(blob, `${safeTitle}.md`);
      addToast({ type: 'success', message: `Berkas ${safeTitle}.md berhasil diunduh.` });
      setIsExportMenuOpen(false);
    } catch (err) {
      console.error('Failed to download markdown:', err);
      addToast({ type: 'error', message: 'Gagal mengunduh berkas Markdown.' });
    }
  };

  const handlePrintDocument = () => {
    setIsExportMenuOpen(false);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;

  return (
    <div className="flex h-full animate-in fade-in duration-500">
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-6 pb-24 print:p-0 print:overflow-visible">
        {/* Printable View - only visible during window.print() */}
        <div className="hidden print:block print-area font-serif text-black leading-relaxed whitespace-pre-wrap">
          <h1 className="text-3xl font-bold mb-2">{title || draft.title || 'Tanpa Judul'}</h1>
          <div className="text-xs text-gray-600 font-mono mb-6 pb-2 border-b border-gray-300">
            Status: {WRITING_PIPELINE.find(s => s.id === status)?.label || status} · {wordCount} kata · Terakhir disunting: {new Date(draft.updatedAt).toLocaleDateString('id-ID')}
          </div>
          <div className="text-base leading-relaxed whitespace-pre-wrap">{content}</div>
        </div>

        {/* Interactive Editor View - hidden during window.print() */}
        <div className="max-w-3xl mx-auto space-y-6 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print pb-4 border-b border-gray-100">
            <Button variant="ghost" className="gap-2 -ml-3 text-gray-500 hover:text-gray-900" onClick={() => {
              if (isDirtyRef.current) {
                setIsLeaveDialogOpen(true);
              } else {
                navigate("/writing");
              }
            }}>
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali</span>
            </Button>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <Button 
                variant="outline" 
                className="gap-2 text-gray-900 bg-gray-50 border-gray-200 hover:bg-gray-100 hover:border-gray-300" 
                onClick={handleAnalyzeContent}
                disabled={isAnalyzing}
              >
                {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span className="hidden sm:inline">{isAnalyzing ? "Menganalisis..." : "Analisis Draf"}</span>
              </Button>
              <Button variant="ghost" className="gap-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100" onClick={() => setIsDeleteDialogOpen(true)} title="Hapus Draf">
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Hapus</span>
              </Button>
              <div className="relative group">
                <select 
                  value={status}
                  onChange={(e) => {
                     setStatus(e.target.value as WritingStatus);
                     updateDraft(draft.id, { status: e.target.value as WritingStatus });
                  }}
                  className="appearance-none bg-white border border-gray-200 text-gray-700 h-11 md:h-9 pl-3 pr-8 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-gray-900/10 focus:border-gray-900 cursor-pointer"
                >
                  {WRITING_PIPELINE.map(stage => (
                    <option key={stage.id} value={stage.id}>{stage.label}</option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              </div>

              {/* Export Dropdown */}
              <div className="relative" ref={exportMenuRef}>
                <Button 
                  variant="outline" 
                  onClick={() => setIsExportMenuOpen(!isExportMenuOpen)}
                  className="gap-2 text-gray-900 bg-white border-gray-200 hover:bg-gray-50 rounded-xl"
                >
                  <Share2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Ekspor</span>
                  <ChevronDown className="w-3.5 h-3.5 text-gray-500" />
                </Button>

                {isExportMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-lg border border-gray-200 py-1.5 z-50 animate-in fade-in duration-150">
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wider font-mono border-b border-gray-100">
                      Format Ekspor
                    </div>
                    <button
                      onClick={handleCopyMarkdown}
                      className="w-full text-left px-3 py-2.5 sm:py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Copy className="w-4 h-4 text-gray-500" />
                      <span>Salin Markdown (+ YAML)</span>
                    </button>
                    <button
                      onClick={handleDownloadMarkdown}
                      className="w-full text-left px-3 py-2.5 sm:py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Download className="w-4 h-4 text-gray-500" />
                      <span>Unduh Berkas (.md)</span>
                    </button>
                    <button
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        setIsLiteraryExportOpen(true);
                      }}
                      className="w-full text-left px-3 py-2.5 sm:py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <BookOpen className="w-4 h-4 text-gray-500" />
                      <span>Ekspor Literer (PDF &amp; HTML)</span>
                    </button>
                    <button
                      onClick={handlePrintDocument}
                      className="w-full text-left px-3 py-2.5 sm:py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Printer className="w-4 h-4 text-gray-500" />
                      <span>Cetak Cepat Halaman</span>
                    </button>
                    <div className="px-3 py-1.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wider font-mono border-t border-b border-gray-100 mt-1">
                      Penerbitan
                    </div>
                    <button
                      onClick={() => {
                        setIsExportMenuOpen(false);
                        setIsPublishWebhookOpen(true);
                      }}
                      className="w-full text-left px-3 py-2.5 sm:py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2.5 transition-colors cursor-pointer min-h-[44px] sm:min-h-0"
                    >
                      <Globe className="w-4 h-4 text-gray-500" />
                      <span>Terbitkan via Webhook</span>
                    </button>
                  </div>
                )}
              </div>

              <span
                className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-full border ${
                  isSaving
                    ? "text-gray-600 border-gray-200 bg-gray-50"
                    : isDirty
                      ? "text-amber-800 border-amber-200 bg-amber-50"
                      : "text-gray-600 border-gray-200 bg-white"
                }`}
                role="status"
              >
                <span className={`w-2 h-2 rounded-full ${isSaving ? "bg-gray-400 animate-pulse" : isDirty ? "bg-amber-500" : "bg-gray-900"}`} />
                {isSaving ? "Menyimpan…" : isDirty ? "Belum tersimpan" : "Tersimpan"}
              </span>
              <Button onClick={handleSave} className="gap-2 bg-gray-900 text-white hover:bg-gray-800 rounded-xl">
                <Save className="w-4 h-4" />
                <span>{isSaving ? "Menyimpan…" : "Simpan Draf"}</span>
              </Button>
            </div>
          </div>

          <div className="space-y-6">
            {aiSuggestions && (
              <div className="bg-gray-50 border border-gray-200 rounded-2xl p-4 mb-2 animate-in slide-in-from-top duration-300">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-gray-900" />
                    <h3 className="text-sm font-semibold text-gray-900 font-display">Saran AI (Draf)</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={discardSuggestions} className="text-gray-600 hover:text-gray-900 hover:bg-gray-100">Tolak</Button>
                    <Button size="sm" onClick={approveSuggestions} className="bg-gray-900 hover:bg-gray-800 text-white gap-1">
                      <Check className="w-3.5 h-3.5" /> Terima Saran
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 items-center mb-3">
                  <div className="flex items-center gap-2 text-xs text-gray-700 font-mono">
                    <span className="text-gray-400">Ikon:</span>
                    {(() => {
                      const Icon = (LucideIcons as any)[aiSuggestions.icon] || LucideIcons.FileText;
                      return <Icon className="w-4 h-4 text-gray-900" />;
                    })()}
                    <span className="font-medium text-gray-900">{aiSuggestions.icon}</span>
                  </div>
                  {aiSuggestions.tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 items-center text-xs font-mono text-gray-700">
                      <span className="text-gray-400">Tag:</span>
                      {aiSuggestions.tags.map((t, i) => (
                        <span key={i} className="font-medium text-gray-900">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-gray-500 font-mono pt-2 border-t border-gray-200">
                  Hasil AI — periksa ke sumber sebelum dijadikan pegangan.
                </p>
              </div>
            )}

            <div className="flex items-center gap-3 sm:gap-4">
              {draft.icon && (
                <div className="p-2.5 sm:p-3 bg-gray-50 rounded-2xl border border-gray-100 shrink-0">
                  {(() => {
                     const Icon = (LucideIcons as any)[draft.icon] || LucideIcons.FileText;
                     return <Icon className="w-6 h-6 sm:w-8 sm:h-8 text-gray-900" />;
                  })()}
                </div>
              )}
              <input
                ref={titleRef}
                type="text"
                value={title}
                onChange={(e) => { setTitle(e.target.value); markDirty(); }}
                className="text-2xl sm:text-4xl font-bold tracking-tight text-gray-900 bg-transparent border-none outline-none w-full placeholder:text-gray-300 focus:ring-0 p-0 font-display"
                placeholder="Judul Dokumen"
              />
            </div>
            
            <div className="flex flex-wrap items-start justify-between gap-3 border-y border-gray-100 py-3">
              <MetadataRow
                items={[
                  `${wordCount} kata`,
                  `Disunting ${new Date(draft.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`,
                  new Date(draft.updatedAt).toLocaleDateString('id-ID'),
                ]}
              />
              <VoiceInputButton
                targetRef={contentRef}
                value={content}
                onValueChange={(next) => { setContent(next); markDirty(); }}
                label="Dikte Paragraf"
              />
            </div>

            <textarea
              ref={contentRef}
              value={content}
              onChange={(e) => { setContent(e.target.value); markDirty(); }}
              className="w-full min-h-[540px] text-base sm:text-lg leading-relaxed text-gray-800 bg-transparent border-none outline-none resize-none placeholder:text-gray-300 focus:ring-0 p-0 font-sans"
              placeholder="Mulai menulis atau mendikte draf Anda..."
            />
          </div>
        </div>
      </div>

      <div className="no-print print:hidden">
        <ContextualSidebar 
          title={title} 
          content={content} 
          currentDraftId={draft.id} 
          onInsertWikilink={(linkTitle) => {
            setContent(prev => `${prev} [[${linkTitle}]] `);
          }}
        />
      </div>

      <ConfirmDialog
        open={isLeaveDialogOpen}
        onOpenChange={setIsLeaveDialogOpen}
        title="Buang perubahan yang belum tersimpan?"
        description="Draf ini memiliki perubahan yang belum disimpan. Meninggalkan halaman akan membuang perubahan tersebut."
        confirmLabel="Buang Perubahan"
        cancelLabel="Tetap di Sini"
        onConfirm={() => navigate("/writing")}
      />
      <ConfirmDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        title="Hapus Draf"
        description={`Apakah Anda yakin ingin menghapus "${draft.title}"? Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Hapus Draf"
        onConfirm={handleDelete}
      />

      <PublishWebhookModal
        isOpen={isPublishWebhookOpen}
        onClose={() => setIsPublishWebhookOpen(false)}
        draft={draft}
      />

      <ExportLiteraryModal
        isOpen={isLiteraryExportOpen}
        onClose={() => setIsLiteraryExportOpen(false)}
        draft={draft}
        currentTitle={title}
        currentContent={content}
      />
    </div>
  );
}
