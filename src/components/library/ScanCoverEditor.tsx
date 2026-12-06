/**
 * Editor "Mode Scan" untuk sampul buku.
 *
 * Alur: pengguna memilih foto sampul -> foto dimuat (koreksi orientasi
 * EXIF) -> sudut sampul terdeteksi otomatis dengan OpenCV.js (lazy,
 * fallback ke persegi inset bila gagal) -> pengguna menggeser 4 handle
 * sudut -> pratinjau hasil warp diperbarui live -> pengguna membandingkan
 * sebelum/sesudah lewat slider, memilih rasio aspek, lalu memakai hasil
 * scan, mengunduhnya, atau mengunggah biasa.
 *
 * Semua pemrosesan client-side, tanpa API. OpenCV.js hanya dimuat saat
 * editor ini dibuka (dynamic import di `scanDetect.ts`).
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  AlertCircle,
  Check,
  ChevronsLeftRight,
  Download,
  Loader2,
  RotateCcw,
  ScanLine,
  Upload,
} from "lucide-react";
import { Button } from "../ui/Button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../ui/Dialog";
import { cn } from "../../utils/cn";
import { detectCoverQuad } from "../../utils/scanDetect";
import {
  SCAN_PREVIEW_WIDTH,
  clampQuadToBounds,
  defaultScanQuad,
  loadImageFileToBuffer,
  pixelBufferToDataUrl,
  processScannedCover,
  resolveScanOutputSize,
  validateQuad,
  type PixelBuffer,
  type ScanAspect,
  type ScanPoint,
  type ScanQuad,
  type WarpProgress,
} from "../../utils/scanCover";

export interface ScanCoverEditorProps {
  open: boolean;
  file: File | null;
  onUseScan: (dataUrl: string) => void;
  onUseOriginal: () => void;
  onClose: () => void;
}

interface LoadedSource {
  buffer: PixelBuffer;
  displayUrl: string;
  width: number;
  height: number;
}

interface FullScanResult {
  dataUrl: string;
  mime: "webp" | "jpeg";
}

const CORNER_LABELS = ["kiri atas", "kanan atas", "kanan bawah", "kiri bawah"];

const PHASE_LABELS: Record<WarpProgress["phase"], string> = {
  warp: "Meluruskan sudut…",
  flatten: "Meratakan cahaya…",
  levels: "Menyeimbangkan warna…",
  sharpen: "Menajamkan…",
  done: "Selesai.",
};

const ASPECT_OPTIONS: Array<{ value: ScanAspect; label: string; hint: string }> = [
  { value: "3:4", label: "3:4", hint: "Sampul buku" },
  { value: "2:3", label: "2:3", hint: "Sampul tinggi" },
  { value: "edges", label: "Ikut tepi", hint: "Bentuk sudut yang ditandai" },
];

function formatScanFileName(mime: "webp" | "jpeg"): string {
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
  return `scan-sampul-${stamp}.${mime === "webp" ? "webp" : "jpg"}`;
}

function ScanCompareSlider({
  originalUrl,
  scannedUrl,
  aspectRatio,
}: {
  originalUrl: string;
  scannedUrl: string;
  aspectRatio: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(50);
  const draggingRef = useRef(false);

  const updateFromClientX = (clientX: number): void => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.min(100, Math.max(0, pct)));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    e.preventDefault();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };

  const endDrag = (): void => {
    draggingRef.current = false;
  };

  return (
    <div>
      <p className="text-xs font-medium text-gray-700 mb-1.5">Bandingkan sebelum dan sesudah</p>
      <div
        ref={containerRef}
        role="group"
        aria-label="Pembanding foto asli dan hasil scan"
        className="relative w-full max-w-[420px] mx-auto rounded-xl overflow-hidden border border-gray-200 bg-gray-100 touch-none select-none cursor-ew-resize"
        style={{ aspectRatio }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <img
          src={scannedUrl}
          alt="Hasil scan"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <img
          src={originalUrl}
          alt="Foto asli"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
        />
        <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-mono text-white pointer-events-none">
          Asli
        </span>
        <span className="absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-mono text-white pointer-events-none">
          Hasil scan
        </span>
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-white shadow pointer-events-none"
          style={{ left: `${position}%` }}
        />
        <button
          type="button"
          role="slider"
          aria-label="Geser pembanding sebelum dan sesudah"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position)}
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white text-gray-900 shadow-md cursor-ew-resize"
          style={{ left: `${position}%` }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 2;
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setPosition((p) => Math.max(0, p - step));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setPosition((p) => Math.min(100, p + step));
            }
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            updateFromClientX(e.clientX);
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <ChevronsLeftRight className="w-5 h-5" />
        </button>
      </div>
      <p className="text-[11px] text-gray-500 mt-1.5 text-center">
        Geser garis pemisah untuk membandingkan foto asli dengan hasil scan.
      </p>
    </div>
  );
}

export function ScanCoverEditor({
  open,
  file,
  onUseScan,
  onUseOriginal,
  onClose,
}: ScanCoverEditorProps) {
  const [source, setSource] = useState<LoadedSource | null>(null);
  const [loadError, setLoadError] = useState("");
  const [corners, setCorners] = useState<ScanQuad | null>(null);
  const [aspect, setAspect] = useState<ScanAspect>("3:4");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [detection, setDetection] = useState<"idle" | "loading" | "found" | "not-found" | "failed">(
    "idle"
  );
  const [processing, setProcessing] = useState<WarpProgress | null>(null);
  const [processError, setProcessError] = useState("");
  const [fullResult, setFullResult] = useState<FullScanResult | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const boxRef = useRef<HTMLDivElement>(null);
  const dragIndexRef = useRef<number | null>(null);
  const previewTokenRef = useRef(0);

  // Muat foto + deteksi sudut saat editor dibuka.
  useEffect(() => {
    if (!open || !file) return;
    let cancelled = false;
    setSource(null);
    setLoadError("");
    setCorners(null);
    setPreviewUrl(null);
    setPreviewBusy(false);
    setDetection("idle");
    setProcessing(null);
    setProcessError("");
    setFullResult(null);
    setDragIndex(null);

    loadImageFileToBuffer(file)
      .then((loaded) => {
        if (cancelled) {
          URL.revokeObjectURL(loaded.displayUrl);
          return;
        }
        // Pratinjau memakai dataUrl (tanpa decode foto full-res); object URL dilepas.
        URL.revokeObjectURL(loaded.displayUrl);
        setSource({
          buffer: loaded.buffer,
          displayUrl: loaded.displayDataUrl,
          width: loaded.width,
          height: loaded.height,
        });
        setCorners(defaultScanQuad(loaded.width, loaded.height));
        setDetection("loading");
        return detectCoverQuad(loaded.buffer)
          .then((detected) => {
            if (cancelled) return;
            if (detected) {
              setCorners(
                clampQuadToBounds(detected.quad, loaded.width, loaded.height)
              );
              setDetection("found");
            } else {
              setDetection("not-found");
            }
          })
          .catch(() => {
            if (!cancelled) setDetection("failed");
          });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : "Foto tidak dapat dibaca oleh peramban.";
        setLoadError(msg);
        setDetection("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [open, file]);

  // Pratinjau live (resolusi rendah, debounce) setiap sudut/aspek berubah.
  useEffect(() => {
    if (!open || !source || !corners) return;
    const token = ++previewTokenRef.current;
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      const output = resolveScanOutputSize(aspect, corners);
      const previewHeight = Math.round((SCAN_PREVIEW_WIDTH * output.height) / output.width);
      void processScannedCover(source.buffer, corners, {
        outputWidth: SCAN_PREVIEW_WIDTH,
        outputHeight: previewHeight,
      })
        .then((result) => {
          if (previewTokenRef.current !== token) return;
          if (result) setPreviewUrl(pixelBufferToDataUrl(result, 0.85));
        })
        .catch(() => {
          // Pratinjau gagal: biarkan pratinjau lama; proses penuh akan memberi pesan.
        })
        .finally(() => {
          if (previewTokenRef.current === token) setPreviewBusy(false);
        });
    }, 150);
    return () => clearTimeout(timer);
  }, [open, source, corners, aspect]);

  const outputSize = corners ? resolveScanOutputSize(aspect, corners) : null;

  const pointFromClient = (clientX: number, clientY: number): ScanPoint | null => {
    const el = boxRef.current;
    const src = source;
    if (!el || !src) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.min(src.width, Math.max(0, ((clientX - rect.left) / rect.width) * src.width)),
      y: Math.min(src.height, Math.max(0, ((clientY - rect.top) / rect.height) * src.height)),
    };
  };

  const moveCorner = (index: number, p: ScanPoint): void => {
    setCorners((prev) => {
      if (!prev) return prev;
      const next = [...prev] as ScanQuad;
      next[index] = p;
      return next;
    });
    setFullResult(null);
  };

  const handleCornerPointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    index: number
  ): void => {
    e.preventDefault();
    e.stopPropagation();
    dragIndexRef.current = index;
    setDragIndex(index);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCornerPointerMove = (
    e: ReactPointerEvent<HTMLButtonElement>,
    index: number
  ): void => {
    if (dragIndexRef.current !== index) return;
    const p = pointFromClient(e.clientX, e.clientY);
    if (p) moveCorner(index, p);
  };

  const endCornerDrag = (): void => {
    dragIndexRef.current = null;
    setDragIndex(null);
  };

  const nudgeCorner = (index: number, dx: number, dy: number): void => {
    const src = source;
    setCorners((prev) => {
      if (!prev || !src) return prev;
      const next = [...prev] as ScanQuad;
      next[index] = {
        x: Math.min(src.width, Math.max(0, prev[index].x + dx)),
        y: Math.min(src.height, Math.max(0, prev[index].y + dy)),
      };
      return next;
    });
    setFullResult(null);
  };

  const runFullProcess = async (): Promise<FullScanResult | null> => {
    if (!source || !corners) return null;
    const invalid = validateQuad(corners, source.width, source.height);
    if (invalid) {
      setProcessError(invalid);
      return null;
    }
    setProcessError("");
    setProcessing({ phase: "warp", fraction: 0 });
    try {
      const output = resolveScanOutputSize(aspect, corners);
      const result = await processScannedCover(source.buffer, corners, {
        outputWidth: output.width,
        outputHeight: output.height,
        onProgress: (p) => setProcessing(p),
      });
      if (!result) {
        setProcessError("Sudut sampul tidak dapat diproses. Coba geser sudutnya lalu ulangi.");
        setProcessing(null);
        return null;
      }
      const dataUrl = pixelBufferToDataUrl(result);
      const mime: "webp" | "jpeg" = dataUrl.startsWith("data:image/webp") ? "webp" : "jpeg";
      const full: FullScanResult = { dataUrl, mime };
      setFullResult(full);
      setProcessing(null);
      return full;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Hasil scan gagal diproses.";
      setProcessError(msg);
      setProcessing(null);
      return null;
    }
  };

  const handleUseScan = async (): Promise<void> => {
    const result = fullResult ?? (await runFullProcess());
    if (!result) return;
    onUseScan(result.dataUrl);
  };

  const handleDownload = async (): Promise<void> => {
    const result = fullResult ?? (await runFullProcess());
    if (!result) return;
    const a = document.createElement("a");
    a.href = result.dataUrl;
    a.download = formatScanFileName(result.mime);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const aspectRatio = outputSize ? `${outputSize.width} / ${outputSize.height}` : "3 / 4";

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()} maxWidthClass="max-w-2xl">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-gray-700" />
          Mode Scan — Sampul Buku
        </DialogTitle>
        <p className="text-sm text-gray-500 leading-relaxed">
          Seret keempat sudut ke ujung sampul. Foto akan diluruskan, cahayanya diratakan, dan
          dipotong tepat di tepi sampul — seperti hasil scan.
        </p>
      </DialogHeader>
      <DialogContent className="space-y-4">
        {loadError ? (
          <div className="p-3 rounded-xl border border-gray-300 bg-gray-50 flex items-start gap-2 text-xs text-gray-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {loadError} Coba pilih foto lain, atau gunakan tombol &ldquo;Unggah biasa&rdquo; di
              bawah.
            </span>
          </div>
        ) : !source || !corners ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Memuat foto…</span>
          </div>
        ) : (
          <>
            {/* Area foto + handle sudut */}
            <div>
              <div
                ref={boxRef}
                className="relative w-full max-w-[420px] mx-auto touch-none select-none"
                style={{ aspectRatio: `${source.width} / ${source.height}` }}
              >
                <img
                  src={source.displayUrl}
                  alt="Foto sampul yang akan dipindai"
                  draggable={false}
                  className="absolute inset-0 h-full w-full object-cover rounded-xl border border-gray-200"
                />
                <svg
                  className="absolute inset-0 h-full w-full pointer-events-none"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <polygon
                    points={corners
                      .map((p) => `${(p.x / source.width) * 100},${(p.y / source.height) * 100}`)
                      .join(" ")}
                    fill="rgba(17, 24, 39, 0.12)"
                    stroke="#111827"
                    strokeOpacity="0.35"
                    strokeWidth="1.2"
                    vectorEffect="non-scaling-stroke"
                  />
                  <polygon
                    points={corners
                      .map((p) => `${(p.x / source.width) * 100},${(p.y / source.height) * 100}`)
                      .join(" ")}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="1.2"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                {corners.map((p, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Sudut ${CORNER_LABELS[i]} — seret untuk menggeser`}
                    className={cn(
                      "absolute z-10 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center active:cursor-grabbing",
                      dragIndex === i && "cursor-grabbing"
                    )}
                    style={{
                      left: `${(p.x / source.width) * 100}%`,
                      top: `${(p.y / source.height) * 100}%`,
                    }}
                    onPointerDown={(e) => handleCornerPointerDown(e, i)}
                    onPointerMove={(e) => handleCornerPointerMove(e, i)}
                    onPointerUp={endCornerDrag}
                    onPointerCancel={endCornerDrag}
                    onKeyDown={(e) => {
                      const step = e.shiftKey ? 16 : 4;
                      if (e.key === "ArrowLeft") {
                        e.preventDefault();
                        nudgeCorner(i, -step, 0);
                      } else if (e.key === "ArrowRight") {
                        e.preventDefault();
                        nudgeCorner(i, step, 0);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        nudgeCorner(i, 0, -step);
                      } else if (e.key === "ArrowDown") {
                        e.preventDefault();
                        nudgeCorner(i, 0, step);
                      }
                    }}
                  >
                    <span
                      className={cn(
                        "block h-5 w-5 rounded-full border-2 border-white bg-gray-900/80 shadow-md",
                        dragIndex === i && "ring-2 ring-gray-900 ring-offset-2 ring-offset-white"
                      )}
                    />
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 mt-2">
                <p className="text-[11px] text-gray-500">
                  {detection === "loading" ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Mendeteksi sudut sampul…
                    </span>
                  ) : detection === "found" ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-gray-700" />
                      Sudut terdeteksi otomatis — geser bila kurang pas.
                    </span>
                  ) : detection === "not-found" || detection === "failed" ? (
                    <span className="inline-flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Sudut tidak terdeteksi otomatis — silakan geser keempat sudut secara manual.
                    </span>
                  ) : (
                    "Geser sudut ke ujung sampul."
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCorners(defaultScanQuad(source.width, source.height));
                    setFullResult(null);
                  }}
                  className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-xl px-2 py-1 text-xs font-medium text-gray-600 hover:text-gray-900 cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset sudut
                </button>
              </div>
            </div>

            {/* Pilihan rasio aspek */}
            <div>
              <p className="text-xs font-medium text-gray-700 mb-1.5">Rasio aspek hasil scan</p>
              <div className="grid grid-cols-3 gap-1 p-1 bg-gray-100 rounded-xl border border-gray-200/70">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={aspect === opt.value}
                    onClick={() => {
                      setAspect(opt.value);
                      setFullResult(null);
                    }}
                    title={opt.hint}
                    className={cn(
                      "min-h-[44px] sm:min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                      aspect === opt.value
                        ? "bg-white text-gray-900 shadow-xs"
                        : "text-gray-600 hover:text-gray-900"
                    )}
                  >
                    {opt.label}
                    <span className="block text-[10px] font-normal text-gray-500">
                      {opt.hint}
                    </span>
                  </button>
                ))}
              </div>
              {outputSize ? (
                <p className="text-[11px] text-gray-500 mt-1.5 font-mono">
                  Hasil akhir: {outputSize.width}×{outputSize.height} WebP
                </p>
              ) : null}
            </div>

            {/* Pratinjau + slider banding */}
            {previewUrl ? (
              <ScanCompareSlider
                originalUrl={source.displayUrl}
                scannedUrl={previewUrl}
                aspectRatio={aspectRatio}
              />
            ) : (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Menyiapkan pratinjau hasil scan…</span>
              </div>
            )}
            {previewBusy && previewUrl ? (
              <p className="text-[11px] text-gray-500 text-center -mt-2">
                Memperbarui pratinjau…
              </p>
            ) : null}

            {processing ? (
              <div className="p-3 rounded-xl border border-gray-200 bg-gray-50 space-y-2">
                <div className="flex items-center justify-between text-xs text-gray-700">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {PHASE_LABELS[processing.phase]}
                  </span>
                  <span className="font-mono">{Math.round(processing.fraction * 100)}%</span>
                </div>
                <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className="h-full bg-gray-900 transition-all duration-200"
                    style={{ width: `${Math.round(processing.fraction * 100)}%` }}
                  />
                </div>
              </div>
            ) : null}

            {processError ? (
              <div className="p-3 rounded-xl border border-gray-300 bg-gray-50 flex items-start gap-2 text-xs text-gray-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{processError}</span>
              </div>
            ) : null}
          </>
        )}
      </DialogContent>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={processing !== null}>
          Batal
        </Button>
        <Button
          variant="outline"
          onClick={() => void handleDownload()}
          disabled={!source || processing !== null}
          className="gap-2"
        >
          <Download className="w-4 h-4" />
          Unduh hasil scan
        </Button>
        <Button
          variant="outline"
          onClick={onUseOriginal}
          disabled={!source || processing !== null}
          className="gap-2"
        >
          <Upload className="w-4 h-4" />
          Unggah biasa
        </Button>
        <Button
          onClick={() => void handleUseScan()}
          disabled={!source || !corners || processing !== null}
          className="gap-2"
        >
          <Check className="w-4 h-4" />
          Pakai hasil scan
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
