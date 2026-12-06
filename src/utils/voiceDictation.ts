export type VoiceLanguage = 'id-ID' | 'en-US' | 'ar-SA';

export interface VoiceLanguageOption {
  code: VoiceLanguage;
  shortLabel: string;
  label: string;
}

export const VOICE_LANGUAGES: readonly VoiceLanguageOption[] = [
  { code: 'id-ID', shortLabel: 'ID', label: 'Bahasa Indonesia' },
  { code: 'en-US', shortLabel: 'EN', label: 'English' },
  { code: 'ar-SA', shortLabel: 'AR', label: 'العربية' },
] as const;

export const DEFAULT_VOICE_LANGUAGE: VoiceLanguage = 'id-ID';
export const VOICE_LANGUAGE_STORAGE_KEY = 'madrasah_voice_lang';
export const VOICE_MAX_RECORDING_SECONDS = 90;
export const VOICE_MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

export const SUPPORTED_AUDIO_MIME_CANDIDATES: readonly string[] = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/wav',
];

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/x-m4a',
  'audio/m4a',
]);

export function normalizeVoiceLanguage(raw: unknown): VoiceLanguage {
  const value = String(raw || '').trim();
  if (value === 'en-US' || value === 'ar-SA' || value === 'id-ID') {
    return value;
  }
  return DEFAULT_VOICE_LANGUAGE;
}

export function getNextVoiceLanguage(current: VoiceLanguage): VoiceLanguage {
  const idx = VOICE_LANGUAGES.findIndex((item) => item.code === current);
  const nextIdx = idx === -1 ? 0 : (idx + 1) % VOICE_LANGUAGES.length;
  return VOICE_LANGUAGES[nextIdx].code;
}

export function getVoiceLanguageMeta(code: VoiceLanguage): VoiceLanguageOption {
  return VOICE_LANGUAGES.find((item) => item.code === code) || VOICE_LANGUAGES[0];
}

export function pickSupportedAudioMimeType(
  isTypeSupported?: (mime: string) => boolean
): string {
  if (typeof isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  for (const candidate of SUPPORTED_AUDIO_MIME_CANDIDATES) {
    try {
      if (isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore probe failure on unsupported browser builds
    }
  }
  return 'audio/webm';
}

export function normalizeAudioMimeType(rawMime: unknown): string {
  const base = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'video/webm') return 'audio/webm';
  return base || 'audio/webm';
}

export function isAllowedAudioMimeType(rawMime: unknown): boolean {
  const normalized = normalizeAudioMimeType(rawMime);
  return ALLOWED_AUDIO_MIME_TYPES.has(normalized);
}

export function stripBase64DataUrlPrefix(input: string): string {
  const trimmed = input.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).trim();
  }
  return trimmed;
}

export function estimateBase64ByteSize(base64: string): number {
  const clean = stripBase64DataUrlPrefix(base64).replace(/\s+/g, '');
  if (!clean) return 0;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

export interface InsertTranscriptParams {
  currentValue: string;
  transcript: string;
  selectionStart?: number | null;
  selectionEnd?: number | null;
  mode?: 'append' | 'replace';
}

export interface InsertTranscriptResult {
  value: string;
  cursorPosition: number;
}

export function insertTranscriptAtSelection({
  currentValue,
  transcript,
  selectionStart,
  selectionEnd,
  mode = 'append',
}: InsertTranscriptParams): InsertTranscriptResult {
  const cleanTranscript = transcript.replace(/\s+/g, ' ').trim();
  if (!cleanTranscript) {
    return {
      value: currentValue,
      cursorPosition: currentValue.length,
    };
  }

  if (mode === 'replace') {
    return {
      value: cleanTranscript,
      cursorPosition: cleanTranscript.length,
    };
  }

  const len = currentValue.length;
  const hasValidRange =
    typeof selectionStart === 'number' &&
    !Number.isNaN(selectionStart) &&
    selectionStart >= 0 &&
    selectionStart <= len;

  const start = hasValidRange ? selectionStart : len;
  const end =
    hasValidRange &&
    typeof selectionEnd === 'number' &&
    !Number.isNaN(selectionEnd) &&
    selectionEnd >= start &&
    selectionEnd <= len
      ? selectionEnd
      : start;

  const before = currentValue.slice(0, start);
  const after = currentValue.slice(end);

  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const needsTrailingSpace = after.length > 0 && !/^\s/.test(after);

  const prefix = needsLeadingSpace ? ' ' : '';
  const suffix = needsTrailingSpace ? ' ' : '';

  const inserted = `${prefix}${cleanTranscript}${suffix}`;
  const value = `${before}${inserted}${after}`;
  const cursorPosition = before.length + prefix.length + cleanTranscript.length;

  return { value, cursorPosition };
}

export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function shouldFallbackFromSpeechError(errorCode: string): boolean {
  const normalized = String(errorCode || '').toLowerCase().trim();
  return (
    normalized === 'service-not-allowed' ||
    normalized === 'network' ||
    normalized === 'language-not-supported' ||
    normalized === 'audio-capture'
  );
}

export function mapVoiceErrorMessage(errorCodeOrMessage: string): string {
  const raw = String(errorCodeOrMessage || '').trim();
  const lower = raw.toLowerCase();

  if (lower.includes('not-allowed') || lower.includes('permission') || lower.includes('notallowederror')) {
    return 'Izin mikrofon ditolak. Aktifkan akses mikrofon pada pengaturan peramban Anda.';
  }
  if (lower.includes('notfounderror') || lower.includes('audio-capture') || lower.includes('no microphone')) {
    return 'Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain.';
  }
  if (lower.includes('no-speech') || lower.includes('empty-audio')) {
    return 'Suara tidak terdeteksi. Dekatkan mikrofon lalu coba bicara kembali.';
  }
  if (lower.includes('too-large') || lower.includes('terlalu besar')) {
    return 'Rekaman suara melebihi batas ukuran. Gunakan segmen dikte yang lebih singkat.';
  }
  if (lower.includes('unsupported')) {
    return 'Peramban ini tidak mendukung perekaman mikrofon.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('terputus')) {
    return 'Koneksi ke layanan transkripsi suara terganggu. Periksa jaringan Anda.';
  }
  if (lower.includes('aborted')) {
    return 'Sesi dikte dibatalkan.';
  }

  return raw || 'Gagal memproses input suara. Silakan coba lagi atau ketik manual.';
}

export function buildTranscriptionPrompt(language: VoiceLanguage): string {
  const langInstruction =
    language === 'id-ID'
      ? 'Bahasa utama pembicara adalah Bahasa Indonesia (mungkin disertai istilah Arab, Inggris, atau akademis).'
      : language === 'ar-SA'
      ? 'The primary spoken language is Arabic (potentially mixed with Indonesian or scholarly terminology).'
      : 'The primary spoken language is English (potentially mixed with Indonesian or scholarly terms).';

  return `Transcribe the spoken audio accurately into clean plain text. ${langInstruction} Add natural punctuation and capitalization, preserve technical or scholarly terms accurately, and output ONLY the transcribed text without quotes, labels, or commentary.`;
}

/**
 * Bagian `contents` untuk generateContent transkripsi suara.
 *
 * Perbaikan Round 2 (4 Des 2026): model khusus `gemini-3.5-transcribe`
 * HANYA tersedia lewat Interactions API — pemanggilan lewat
 * `generateContent` mengembalikan 404 NOT_FOUND (terbukti live).
 * Karena itu transkripsi server memakai jalur generateContent yang sama
 * dengan endpoint AI lain (router hybrid `executeAIRequest`), dengan audio
 * sebagai inlineData multimodal + instruksi sebagai teks. Helper ini
 * membangun parts tersebut agar bentuknya terkunci oleh tes.
 */
export function buildTranscriptionContents(
  mimeType: string,
  audioBase64: string,
  language: VoiceLanguage
): Array<Record<string, unknown>> {
  return [
    {
      inlineData: {
        mimeType: normalizeAudioMimeType(mimeType),
        data: stripBase64DataUrlPrefix(audioBase64),
      },
    },
    { text: buildTranscriptionPrompt(language) },
  ];
}
