import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTranscriptionPrompt,
  estimateBase64ByteSize,
  formatRecordingDuration,
  getNextVoiceLanguage,
  insertTranscriptAtSelection,
  isAllowedAudioMimeType,
  mapVoiceErrorMessage,
  normalizeAudioMimeType,
  normalizeVoiceLanguage,
  pickSupportedAudioMimeType,
  shouldFallbackFromSpeechError,
  stripBase64DataUrlPrefix,
} from './voiceDictation';

test('insertTranscriptAtSelection appends cleanly with spacing and handles cursor placement', () => {
  assert.deepEqual(
    insertTranscriptAtSelection({
      currentValue: '',
      transcript: '  Catatan   pertama  ',
    }),
    { value: 'Catatan pertama', cursorPosition: 15 }
  );

  assert.deepEqual(
    insertTranscriptAtSelection({
      currentValue: 'Kalimat awal',
      transcript: 'kalimat lanjutan.',
    }),
    { value: 'Kalimat awal kalimat lanjutan.', cursorPosition: 30 }
  );

  assert.deepEqual(
    insertTranscriptAtSelection({
      currentValue: 'Baris satu\n',
      transcript: 'Baris dua',
    }),
    { value: 'Baris satu\nBaris dua', cursorPosition: 20 }
  );

  // Mid-text insertion with selection range
  const mid = insertTranscriptAtSelection({
    currentValue: 'Konsep ilmu bermanfaat',
    transcript: 'yang',
    selectionStart: 7,
    selectionEnd: 11,
  });
  assert.equal(mid.value, 'Konsep yang bermanfaat');
  assert.equal(mid.cursorPosition, 11);

  // Replace mode for single-line search bar
  assert.deepEqual(
    insertTranscriptAtSelection({
      currentValue: 'lama',
      transcript: 'pencarian baru',
      mode: 'replace',
    }),
    { value: 'pencarian baru', cursorPosition: 14 }
  );
});

test('language normalization and cycling preserve valid choices', () => {
  assert.equal(normalizeVoiceLanguage('en-US'), 'en-US');
  assert.equal(normalizeVoiceLanguage('ar-SA'), 'ar-SA');
  assert.equal(normalizeVoiceLanguage('fr-FR'), 'id-ID');

  assert.equal(getNextVoiceLanguage('id-ID'), 'en-US');
  assert.equal(getNextVoiceLanguage('en-US'), 'ar-SA');
  assert.equal(getNextVoiceLanguage('ar-SA'), 'id-ID');
});

test('MIME probing and normalization handle codecs and allowlist safely', () => {
  const mime = pickSupportedAudioMimeType((m) => m === 'audio/mp4');
  assert.equal(mime, 'audio/mp4');

  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/m4a'), 'audio/mp4');
  assert.equal(isAllowedAudioMimeType('audio/webm;codecs=opus'), true);
  assert.equal(isAllowedAudioMimeType('audio/mp4'), true);
  assert.equal(isAllowedAudioMimeType('text/plain'), false);
});

test('base64 helpers strip prefixes and estimate byte size accurately', () => {
  const raw = 'data:audio/webm;base64,SGVsbG8=';
  assert.equal(stripBase64DataUrlPrefix(raw), 'SGVsbG8=');
  assert.equal(estimateBase64ByteSize(raw), 5);
});

test('duration formatting and error mapping work deterministically', () => {
  assert.equal(formatRecordingDuration(0), '00:00');
  assert.equal(formatRecordingDuration(9), '00:09');
  assert.equal(formatRecordingDuration(75), '01:15');

  assert.equal(shouldFallbackFromSpeechError('service-not-allowed'), true);
  assert.equal(shouldFallbackFromSpeechError('network'), true);
  assert.equal(shouldFallbackFromSpeechError('not-allowed'), false);

  assert.match(mapVoiceErrorMessage('not-allowed'), /Izin mikrofon ditolak/);
  assert.match(mapVoiceErrorMessage('no-speech'), /Suara tidak terdeteksi/);
  assert.match(buildTranscriptionPrompt('id-ID'), /Bahasa Indonesia/);
  assert.match(buildTranscriptionPrompt('ar-SA'), /Arabic/);
});
