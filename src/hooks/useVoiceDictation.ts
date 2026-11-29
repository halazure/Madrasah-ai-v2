import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchWithAuth } from '../lib/api';
import {
  DEFAULT_VOICE_LANGUAGE,
  VOICE_LANGUAGE_STORAGE_KEY,
  VOICE_MAX_AUDIO_BYTES,
  VOICE_MAX_RECORDING_SECONDS,
  VoiceLanguage,
  getNextVoiceLanguage,
  mapVoiceErrorMessage,
  normalizeAudioMimeType,
  normalizeVoiceLanguage,
  pickSupportedAudioMimeType,
  shouldFallbackFromSpeechError,
} from '../utils/voiceDictation';

export type VoiceDictationStatus = 'idle' | 'listening' | 'recording' | 'transcribing' | 'error';
export type VoiceDictationEngine = 'web-speech' | 'gemini-audio' | null;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => SpeechRecognitionLike) : null;
}

function canUseMediaRecorder(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca data rekaman audio.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal mengonversi rekaman audio.'));
    reader.readAsDataURL(blob);
  });
}

function loadStoredLanguage(): VoiceLanguage {
  if (typeof window === 'undefined') return DEFAULT_VOICE_LANGUAGE;
  try {
    return normalizeVoiceLanguage(window.localStorage.getItem(VOICE_LANGUAGE_STORAGE_KEY));
  } catch {
    return DEFAULT_VOICE_LANGUAGE;
  }
}

export interface UseVoiceDictationOptions {
  onTranscript: (text: string) => void;
  defaultLanguage?: VoiceLanguage;
}

export function useVoiceDictation({
  onTranscript,
  defaultLanguage,
}: UseVoiceDictationOptions) {
  const [status, setStatus] = useState<VoiceDictationStatus>('idle');
  const [engine, setEngine] = useState<VoiceDictationEngine>(null);
  const [language, setLanguageState] = useState<VoiceLanguage>(() =>
    defaultLanguage ? normalizeVoiceLanguage(defaultLanguage) : loadStoredLanguage()
  );
  const [interimText, setInterimText] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const statusRef = useRef<VoiceDictationStatus>('idle');
  const setStatusSynced = useCallback((next: VoiceDictationStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMountedRef = useRef(true);
  const manualStopRef = useRef(false);
  const emittedFinalInSessionRef = useRef(false);
  const speechBlockedRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const isSupported = Boolean(getSpeechRecognitionConstructor() || canUseMediaRecorder());

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseMediaStream = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      mediaStreamRef.current = null;
    }
  }, []);

  const stopAllHardware = useCallback(() => {
    clearTimer();
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore abort errors
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    mediaRecorderRef.current = null;
    releaseMediaStream();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, [clearTimer, releaseMediaStream]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopAllHardware();
    };
  }, [stopAllHardware]);

  const startTimer = useCallback(
    (onMaxDuration?: () => void) => {
      clearTimer();
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => {
        setElapsedSeconds((prev) => {
          const next = prev + 1;
          if (next >= VOICE_MAX_RECORDING_SECONDS && onMaxDuration) {
            onMaxDuration();
          }
          return next;
        });
      }, 1000);
    },
    [clearTimer]
  );

  const setLanguage = useCallback((nextLang: VoiceLanguage) => {
    const normalized = normalizeVoiceLanguage(nextLang);
    setLanguageState(normalized);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(VOICE_LANGUAGE_STORAGE_KEY, normalized);
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const cycleLanguage = useCallback(() => {
    setLanguage(getNextVoiceLanguage(language));
  }, [language, setLanguage]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    if (statusRef.current === 'error') {
      setStatusSynced('idle');
    }
  }, [setStatusSynced]);

  const transcribeAudioBlob = useCallback(
    async (blob: Blob, rawMimeType: string, targetLanguage: VoiceLanguage) => {
      if (!isMountedRef.current) return;

      if (!blob || blob.size < 120) {
        setErrorMessage(mapVoiceErrorMessage('empty-audio'));
        setStatusSynced('error');
        setEngine(null);
        return;
      }

      if (blob.size > VOICE_MAX_AUDIO_BYTES) {
        setErrorMessage(mapVoiceErrorMessage('too-large'));
        setStatusSynced('error');
        setEngine(null);
        return;
      }

      setStatusSynced('transcribing');
      setErrorMessage(null);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const audioBase64 = await blobToBase64(blob);
        const res = await fetchWithAuth('/api/ai/transcribe-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: normalizeAudioMimeType(rawMimeType || blob.type),
            language: targetLanguage,
          }),
          signal: controller.signal,
        });

        const data = await res.json().catch(() => ({}));
        if (!isMountedRef.current) return;

        if (!res.ok) {
          setErrorMessage(mapVoiceErrorMessage(data?.error || `HTTP ${res.status}`));
          setStatusSynced('error');
          setEngine(null);
          return;
        }

        const transcript = String(data?.transcript || '').trim();
        if (!transcript) {
          setErrorMessage(mapVoiceErrorMessage('empty-audio'));
          setStatusSynced('error');
          setEngine(null);
          return;
        }

        onTranscriptRef.current(transcript);
        setStatusSynced('idle');
        setEngine(null);
        setElapsedSeconds(0);
      } catch (err: unknown) {
        if (!isMountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err || '');
        if ((err as { name?: string })?.name === 'AbortError') {
          setStatusSynced('idle');
          setEngine(null);
          return;
        }
        setErrorMessage(mapVoiceErrorMessage(msg || 'network'));
        setStatusSynced('error');
        setEngine(null);
      } finally {
        abortControllerRef.current = null;
      }
    },
    [setStatusSynced]
  );

  const startAudioFallback = useCallback(
    async (targetLanguage: VoiceLanguage) => {
      if (!canUseMediaRecorder()) {
        setErrorMessage(mapVoiceErrorMessage('unsupported'));
        setStatusSynced('error');
        setEngine(null);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!isMountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        mediaStreamRef.current = stream;
        audioChunksRef.current = [];
        manualStopRef.current = false;

        const mimeType = pickSupportedAudioMimeType((mime) =>
          typeof MediaRecorder.isTypeSupported === 'function'
            ? MediaRecorder.isTypeSupported(mime)
            : false
        );

        let recorder: MediaRecorder;
        try {
          recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }

        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev: BlobEvent) => {
          if (ev.data && ev.data.size > 0) {
            audioChunksRef.current.push(ev.data);
          }
        };

        recorder.onerror = () => {
          clearTimer();
          releaseMediaStream();
          mediaRecorderRef.current = null;
          if (!isMountedRef.current) return;
          setErrorMessage(mapVoiceErrorMessage('audio-capture'));
          setStatusSynced('error');
          setEngine(null);
        };

        recorder.onstop = () => {
          clearTimer();
          releaseMediaStream();
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          mediaRecorderRef.current = null;
          if (!isMountedRef.current) return;

          const resolvedMime = recorder.mimeType || mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type: resolvedMime });
          void transcribeAudioBlob(blob, resolvedMime, targetLanguage);
        };

        setEngine('gemini-audio');
        setStatusSynced('recording');
        setErrorMessage(null);
        setInterimText('');
        recorder.start(250);
        startTimer(() => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        });
      } catch (err: unknown) {
        releaseMediaStream();
        clearTimer();
        if (!isMountedRef.current) return;
        const name = (err as { name?: string })?.name || '';
        const msg = err instanceof Error ? err.message : String(err || '');
        setErrorMessage(mapVoiceErrorMessage(name || msg));
        setStatusSynced('error');
        setEngine(null);
      }
    },
    [clearTimer, releaseMediaStream, setStatusSynced, startTimer, transcribeAudioBlob]
  );

  const startWebSpeech = useCallback(
    (targetLanguage: VoiceLanguage) => {
      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) {
        void startAudioFallback(targetLanguage);
        return;
      }

      try {
        const recognition = new RecognitionCtor();
        recognition.lang = targetLanguage;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        manualStopRef.current = false;
        emittedFinalInSessionRef.current = false;
        recognitionRef.current = recognition;

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          if (!isMountedRef.current) return;
          let interim = '';
          let finalChunk = '';

          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = res?.[0]?.transcript || '';
            if (res.isFinal) {
              finalChunk += `${transcript} `;
            } else {
              interim += transcript;
            }
          }

          setInterimText(interim.trim());

          const cleanFinal = finalChunk.trim();
          if (cleanFinal) {
            emittedFinalInSessionRef.current = true;
            onTranscriptRef.current(cleanFinal);
          }
        };

        recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
          if (!isMountedRef.current) return;
          const code = event?.error || 'unknown';

          // Cleanup current recognition instance cleanly
          clearTimer();
          recognitionRef.current = null;
          setInterimText('');

          if (code === 'aborted' && manualStopRef.current) {
            setStatusSynced('idle');
            setEngine(null);
            return;
          }

          // Automatic fallback to MediaRecorder + Gemini when browser Web Speech service is unavailable
          if (
            !emittedFinalInSessionRef.current &&
            shouldFallbackFromSpeechError(code) &&
            canUseMediaRecorder()
          ) {
            speechBlockedRef.current = true;
            void startAudioFallback(targetLanguage);
            return;
          }

          setErrorMessage(mapVoiceErrorMessage(code));
          setStatusSynced('error');
          setEngine(null);
        };

        recognition.onend = () => {
          clearTimer();
          if (recognitionRef.current === recognition) {
            recognitionRef.current = null;
          }
          if (!isMountedRef.current) return;
          setInterimText('');
          if (statusRef.current === 'listening') {
            setStatusSynced('idle');
            setEngine(null);
            setElapsedSeconds(0);
          }
        };

        setEngine('web-speech');
        setStatusSynced('listening');
        setErrorMessage(null);
        setInterimText('');
        recognition.start();
        startTimer(() => {
          if (recognitionRef.current) {
            manualStopRef.current = true;
            try {
              recognitionRef.current.stop();
            } catch {
              // Ignore stop error
            }
          }
        });
      } catch (err: unknown) {
        clearTimer();
        recognitionRef.current = null;
        if (canUseMediaRecorder()) {
          speechBlockedRef.current = true;
          void startAudioFallback(targetLanguage);
        } else {
          const msg = err instanceof Error ? err.message : String(err || '');
          setErrorMessage(mapVoiceErrorMessage(msg || 'unsupported'));
          setStatusSynced('error');
          setEngine(null);
        }
      }
    },
    [clearTimer, setStatusSynced, startAudioFallback, startTimer]
  );

  const start = useCallback(() => {
    if (statusRef.current === 'listening' || statusRef.current === 'recording' || statusRef.current === 'transcribing') {
      return;
    }

    setErrorMessage(null);
    setInterimText('');

    const useWebSpeech = Boolean(getSpeechRecognitionConstructor()) && !speechBlockedRef.current;
    if (useWebSpeech) {
      startWebSpeech(language);
    } else if (canUseMediaRecorder()) {
      void startAudioFallback(language);
    } else {
      setErrorMessage(mapVoiceErrorMessage('unsupported'));
      setStatusSynced('error');
      setEngine(null);
    }
  }, [language, setStatusSynced, startAudioFallback, startWebSpeech]);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    clearTimer();

    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
      setInterimText('');
      setStatusSynced('idle');
      setEngine(null);
      setElapsedSeconds(0);
      return;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        releaseMediaStream();
        setStatusSynced('idle');
        setEngine(null);
      }
      return;
    }

    releaseMediaStream();
    setStatusSynced('idle');
    setEngine(null);
  }, [clearTimer, releaseMediaStream, setStatusSynced]);

  const toggle = useCallback(() => {
    if (statusRef.current === 'listening' || statusRef.current === 'recording') {
      stop();
    } else if (statusRef.current !== 'transcribing') {
      start();
    }
  }, [start, stop]);

  return {
    status,
    engine,
    language,
    setLanguage,
    cycleLanguage,
    interimText,
    elapsedSeconds,
    errorMessage,
    clearError,
    isSupported,
    isActive: status === 'listening' || status === 'recording',
    isTranscribing: status === 'transcribing',
    start,
    stop,
    toggle,
  };
}
