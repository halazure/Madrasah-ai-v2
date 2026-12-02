/**
 * Ketahanan integrasi AI (M-2, M-3).
 *
 * Modul bersama antara server (`server/app.ts`) dan klien (`src/lib/api.ts`):
 * klasifikasi error, penundaan retry dengan exponential backoff + jitter,
 * dan `fetchAiWithRetry` untuk pemanggilan AI dari peramban.
 *
 * Aturan retry:
 * - Hanya error sementara yang di-retry: HTTP 429, 503, 504, timeout, dan
 *   kegagalan jaringan. Error permanen (400, 401, 403, 404, 422) tidak
 *   pernah di-retry.
 * - Pembatalan oleh pengguna (AbortSignal dari pemanggil) tidak pernah
 *   di-retry.
 * - Semua pemanggilan AI di aplikasi ini bersifat generatif dan idempotent
 *   (tidak ada efek samping penyimpanan di sisi server), sehingga pengiriman
 *   ulang aman; hasil sukses juga di-cache server selama 2 jam.
 */

export type AiErrorKind =
  | "transient"
  | "quota"
  | "timeout"
  | "auth"
  | "config"
  | "bad_request"
  | "invalid_response"
  | "unknown";

/** Status HTTP yang boleh di-retry. */
export function isRetryableAiStatus(status: number): boolean {
  return status === 429 || status === 503 || status === 504;
}

/**
 * Penundaan retry: exponential backoff dengan jitter.
 * attempt 0 -> ~700ms, attempt 1 -> ~1400ms, attempt 2 -> ~2800ms
 * (ditambah jitter acak 0..jitterMs). `random` dapat di-inject untuk test.
 */
export function computeAiRetryDelayMs(
  attempt: number,
  baseMs = 700,
  jitterMs = 300,
  random: () => number = Math.random
): number {
  const backoff = baseMs * 2 ** Math.max(0, attempt);
  return backoff + Math.floor(random() * jitterMs);
}

export function classifyAiFailure(
  status: number | null,
  message: string
): { kind: AiErrorKind; retryable: boolean } {
  const msg = String(message || "");
  // Error konfigurasi (mis. kunci API belum diatur) tidak pernah di-retry:
  // pengulangan tidak akan mengubah apa pun sampai konfigurasi diperbaiki.
  if (/belum dikonfigurasi|not configured|API key belum|GEMINI_API_KEY/i.test(msg)) {
    return { kind: "config", retryable: false };
  }
  if (status === 429 || /429|RESOURCE_EXHAUSTED|rate limit/i.test(msg)) {
    return { kind: "quota", retryable: true };
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
    return { kind: "auth", retryable: false };
  }
  if (status === 400 || status === 404 || status === 422) {
    return { kind: "bad_request", retryable: false };
  }
  // HTTP 500 hanya dianggap sementara bila pesannya menunjukkan beban
  // berlebih; 500 generik (mis. galat internal tak dikenal) tidak di-retry
  // membabi buta.
  if (
    status === 503 ||
    /503|UNAVAILABLE|lonjakan beban|overloaded|service unavailable/i.test(msg)
  ) {
    return { kind: "transient", retryable: true };
  }
  if (
    status === 504 ||
    /timed?\s*out|timeout|ETIMEDOUT|AbortError|batas waktu/i.test(msg)
  ) {
    return { kind: "timeout", retryable: true };
  }
  if (/Respons AI kosong|Format JSON dari model tidak valid/i.test(msg)) {
    return { kind: "invalid_response", retryable: false };
  }
  if (/ECONNRESET|fetch failed|network|Koneksi.*terputus/i.test(msg)) {
    return { kind: "unknown", retryable: true };
  }
  return { kind: "unknown", retryable: false };
}

/**
 * Error AI bertipe: membawa status HTTP, jenis, dan apakah boleh di-retry.
 * Server menggunakannya agar status asli (503/429/504) tidak hilang menjadi
 * HTTP 500 generik; klien menggunakannya untuk membedakan kegagalan
 * sementara dari error permanen.
 */
export class AiRequestError extends Error {
  readonly status: number;
  readonly code: AiErrorKind;
  readonly retryable: boolean;

  constructor(code: AiErrorKind, status: number, message: string, retryable?: boolean) {
    super(message);
    this.name = "AiRequestError";
    this.code = code;
    this.status = status;
    // Default: hanya transient/quota/timeout yang retryable; kegagalan
    // jaringan (code "unknown") dapat meng-override menjadi retryable.
    this.retryable =
      retryable ?? (code === "transient" || code === "quota" || code === "timeout");
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchAiOptions extends RequestInit {
  /** Jumlah total percobaan (default 3). */
  maxAttempts?: number;
  /** Batas waktu tiap percobaan dalam ms (default 60000). */
  timeoutMs?: number;
  /** Delay dasar backoff dalam ms (default 700). */
  baseDelayMs?: number;
  /** Override delay (untuk test); menerima nomor percobaan (0-based). */
  delayForAttempt?: (attempt: number) => number;
  /** Override fetch (untuk test). */
  fetchFn?: (url: string, init?: RequestInit) => Promise<Response>;
}

/**
 * fetch untuk endpoint AI dengan retry otomatis.
 *
 * - Mengembalikan Response terakhir (termasuk yang !ok) setelah percobaan
 *   habis, agar pemanggil tetap dapat membaca pesan error server.
 * - Melempar AiRequestError hanya untuk timeout/kegagalan jaringan setelah
 *   semua percobaan habis, atau langsung melempar AbortError bila sinyal
 *   dari pemanggil dibatalkan (pembatalan pengguna tidak di-retry).
 */
export async function fetchAiWithRetry(
  url: string,
  init: RequestInit = {},
  options: FetchAiOptions = {}
): Promise<Response> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const timeoutMs = options.timeoutMs ?? 60000;
  const baseDelayMs = options.baseDelayMs ?? 700;
  const fetchFn = options.fetchFn ?? fetch;
  const delayForAttempt =
    options.delayForAttempt ??
    ((attempt: number) => computeAiRetryDelayMs(attempt, baseDelayMs));

  let lastError: AiRequestError | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (init.signal) {
      if (init.signal.aborted) {
        clearTimeout(timer);
        throw new DOMException("Aborted", "AbortError");
      }
      init.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      const res = await fetchFn(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (res.ok || !isRetryableAiStatus(res.status) || attempt === maxAttempts - 1) {
        return res;
      }
      // Status sementara (429/503/504): tunggu lalu coba lagi.
      await sleep(delayForAttempt(attempt));
      continue;
    } catch (err) {
      clearTimeout(timer);
      if (init.signal?.aborted) {
        // Pembatalan pengguna: teruskan apa adanya, tanpa retry.
        throw err;
      }
      const isTimeout = err instanceof Error && err.name === "AbortError";
      lastError = isTimeout
        ? new AiRequestError(
            "timeout",
            504,
            "Permintaan AI melebihi batas waktu maksimal. Silakan coba lagi."
          )
        : new AiRequestError(
            "unknown",
            0,
            "Koneksi ke layanan AI terputus. Silakan coba lagi.",
            true
          );
      if (attempt === maxAttempts - 1) throw lastError;
      await sleep(delayForAttempt(attempt));
    } finally {
      if (init.signal) {
        init.signal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  throw lastError ?? new AiRequestError("unknown", 0, "Gagal menghubungi layanan AI.");
}
