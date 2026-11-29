import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Mic, Square, Loader2, AlertCircle, X } from 'lucide-react';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';
import {
  formatRecordingDuration,
  getVoiceLanguageMeta,
  insertTranscriptAtSelection,
} from '../../utils/voiceDictation';
import { cn } from '../../utils/cn';

export interface VoiceInputButtonProps {
  targetRef?: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  value?: string;
  onValueChange?: (nextValue: string) => void;
  onTranscript?: (transcript: string) => void;
  mode?: 'append' | 'replace';
  variant?: 'default' | 'compact';
  label?: string;
  showLanguageToggle?: boolean;
  showStatusBanner?: boolean;
  statusPlacement?: 'inline' | 'popover';
  autoStart?: boolean;
  disabled?: boolean;
  className?: string;
  statusClassName?: string;
}

export function VoiceInputButton({
  targetRef,
  value,
  onValueChange,
  onTranscript,
  mode = 'append',
  variant = 'default',
  label = 'Dikte Suara',
  showLanguageToggle = true,
  showStatusBanner = true,
  statusPlacement = 'inline',
  autoStart = false,
  disabled = false,
  className,
  statusClassName,
}: VoiceInputButtonProps) {
  // Keep latest controlled value & callbacks in refs to prevent stale closures on rapid phrases
  const latestValueRef = useRef(value ?? '');
  latestValueRef.current = value ?? '';

  const onValueChangeRef = useRef(onValueChange);
  onValueChangeRef.current = onValueChange;

  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const handleTranscript = (transcript: string) => {
    if (onValueChangeRef.current) {
      const el = targetRef?.current;
      const isFocused = typeof document !== 'undefined' && el && document.activeElement === el;
      const selectionStart = isFocused ? el.selectionStart : undefined;
      const selectionEnd = isFocused ? el.selectionEnd : undefined;

      const { value: nextValue, cursorPosition } = insertTranscriptAtSelection({
        currentValue: latestValueRef.current,
        transcript,
        selectionStart,
        selectionEnd,
        mode,
      });

      latestValueRef.current = nextValue;
      onValueChangeRef.current(nextValue);

      if (el && typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          try {
            el.focus();
            el.setSelectionRange(cursorPosition, cursorPosition);
          } catch {
            // Ignore setSelectionRange on input types that disallow selection
          }
        });
      }
    }

    onTranscriptRef.current?.(transcript);
  };

  const {
    status,
    language,
    cycleLanguage,
    interimText,
    elapsedSeconds,
    errorMessage,
    clearError,
    isSupported,
    isActive,
    isTranscribing,
    start,
    toggle,
  } = useVoiceDictation({ onTranscript: handleTranscript });

  const hasAutoStartedRef = useRef(false);
  useEffect(() => {
    if (autoStart && !hasAutoStartedRef.current && !disabled && isSupported) {
      hasAutoStartedRef.current = true;
      start();
    }
    if (!autoStart) {
      hasAutoStartedRef.current = false;
    }
  }, [autoStart, disabled, isSupported, start]);

  if (!isSupported) {
    return null;
  }

  const langMeta = getVoiceLanguageMeta(language);
  const isCompact = variant === 'compact';
  const popoverClasses =
    statusPlacement === 'popover'
      ? 'absolute right-0 top-full mt-1.5 z-40 w-60 sm:w-64 shadow-md bg-white'
      : 'max-w-xs sm:max-w-sm bg-gray-50';

  return (
    <div className={cn('relative inline-flex flex-col items-end gap-1.5', className)}>
      <div className="inline-flex items-center gap-1.5">
        {showLanguageToggle && !isActive && !isTranscribing && (
          <button
            type="button"
            onClick={cycleLanguage}
            disabled={disabled}
            title={`Bahasa dikte: ${langMeta.label} (ketuk untuk ganti)`}
            aria-label={`Ubah bahasa dikte, saat ini ${langMeta.label}`}
            className={cn(
              'inline-flex items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer font-mono text-[11px] font-semibold tracking-wide disabled:opacity-50 disabled:cursor-not-allowed',
              isCompact ? 'h-9 px-2 min-w-[36px]' : 'h-11 md:h-9 px-2.5 min-w-[44px] md:min-w-[38px]'
            )}
          >
            {langMeta.shortLabel}
          </button>
        )}

        <button
          type="button"
          onClick={toggle}
          disabled={disabled || isTranscribing}
          aria-pressed={isActive}
          aria-label={
            isTranscribing
              ? 'Menyalin suara...'
              : isActive
              ? `Hentikan ${label}`
              : `${label} (${langMeta.label})`
          }
          title={
            isTranscribing
              ? 'Menyalin suara...'
              : isActive
              ? 'Ketuk untuk berhenti mendikte'
              : `${label} (${langMeta.label})`
          }
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0',
            isCompact ? 'h-9 px-2.5 min-w-[36px]' : 'h-11 md:h-9 px-3 min-w-[44px]',
            isActive
              ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
              : isTranscribing
              ? 'bg-gray-100 text-gray-800 border-gray-300'
              : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:text-gray-900 hover:border-gray-300'
          )}
        >
          {isTranscribing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              {!isCompact && <span>Menyalin suara…</span>}
            </>
          ) : isActive ? (
            <>
              <span className="w-2 h-2 rounded-full bg-white animate-pulse shrink-0" aria-hidden="true" />
              <Square className="w-3.5 h-3.5 fill-current shrink-0" />
              <span className="font-mono tabular-nums text-[11px]">
                {formatRecordingDuration(elapsedSeconds)}
              </span>
            </>
          ) : (
            <>
              <Mic className="w-4 h-4 shrink-0" />
              {!isCompact && <span className="hidden sm:inline">{label}</span>}
            </>
          )}
        </button>
      </div>

      {showStatusBanner && isActive && interimText && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'px-2.5 py-1.5 rounded-xl border border-gray-200 text-[11px] text-gray-600 leading-snug text-left',
            popoverClasses,
            statusClassName
          )}
        >
          <span className="font-mono text-[10px] uppercase tracking-wider text-gray-400 mr-1.5">
            Mendengar:
          </span>
          <span className="italic text-gray-800">{interimText}</span>
        </div>
      )}

      {showStatusBanner && status === 'error' && errorMessage && (
        <div
          role="alert"
          className={cn(
            'px-2.5 py-1.5 rounded-xl border border-gray-300 text-[11px] text-gray-800 flex items-start gap-1.5 text-left',
            popoverClasses,
            statusClassName
          )}
        >
          <AlertCircle className="w-3.5 h-3.5 text-gray-700 shrink-0 mt-0.5" />
          <span className="flex-1 leading-snug">{errorMessage}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Tutup peringatan suara"
            className="text-gray-400 hover:text-gray-900 p-0.5 rounded cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}
