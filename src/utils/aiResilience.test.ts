import test from "node:test";
import assert from "node:assert/strict";
import {
  AiRequestError,
  classifyAiFailure,
  computeAiRetryDelayMs,
  fetchAiWithRetry,
  isRetryableAiStatus,
} from "./aiResilience";

test("retryable AI statuses are only 429, 503, 504 (M-2, M-3)", () => {
  assert.equal(isRetryableAiStatus(429), true);
  assert.equal(isRetryableAiStatus(503), true);
  assert.equal(isRetryableAiStatus(504), true);
  assert.equal(isRetryableAiStatus(400), false);
  assert.equal(isRetryableAiStatus(401), false);
  assert.equal(isRetryableAiStatus(403), false);
  assert.equal(isRetryableAiStatus(404), false);
  assert.equal(isRetryableAiStatus(422), false);
  assert.equal(isRetryableAiStatus(500), false);
  assert.equal(isRetryableAiStatus(200), false);
});

test("retry delay grows exponentially with jitter (M-2, M-3)", () => {
  const noJitter = () => 0;
  assert.equal(computeAiRetryDelayMs(0, 700, 300, noJitter), 700);
  assert.equal(computeAiRetryDelayMs(1, 700, 300, noJitter), 1400);
  assert.equal(computeAiRetryDelayMs(2, 700, 300, noJitter), 2800);
  const maxJitter = () => 0.999;
  const d = computeAiRetryDelayMs(0, 700, 300, maxJitter);
  assert.ok(d >= 700 && d < 1000);
});

test("error classification distinguishes config errors from transient 500s (M-2, final)", () => {
  // Kunci belum dikonfigurasi: bukan sementara, tidak boleh di-retry.
  assert.deepEqual(
    classifyAiFailure(500, "GEMINI_API_KEY belum dikonfigurasi. Periksa pengaturan di Settings > Secrets."),
    { kind: "config", retryable: false }
  );
  assert.deepEqual(classifyAiFailure(null, "GEMINI_API_KEY belum dikonfigurasi."), {
    kind: "config",
    retryable: false,
  });
  // 500 dengan sinyal beban berlebih tetap dianggap sementara.
  assert.deepEqual(classifyAiFailure(500, "overloaded"), { kind: "transient", retryable: true });
  assert.deepEqual(classifyAiFailure(500, "Service UNAVAILABLE"), {
    kind: "transient",
    retryable: true,
  });
  // 500 generik tanpa sinyal beban: tidak di-retry membabi buta.
  assert.deepEqual(classifyAiFailure(500, "Internal error"), {
    kind: "unknown",
    retryable: false,
  });
  // AiRequestError config membawa retryable=false secara default.
  const config = new AiRequestError("config", 500, "GEMINI_API_KEY belum dikonfigurasi.");
  assert.equal(config.code, "config");
  assert.equal(config.status, 500);
  assert.equal(config.retryable, false);
});

test("error classification distinguishes transient, quota, timeout, auth, permanent (M-2, M-3)", () => {
  assert.deepEqual(classifyAiFailure(503, "overloaded"), { kind: "transient", retryable: true });
  assert.deepEqual(classifyAiFailure(429, "RESOURCE_EXHAUSTED"), { kind: "quota", retryable: true });
  assert.deepEqual(classifyAiFailure(504, "gateway timeout"), { kind: "timeout", retryable: true });
  assert.deepEqual(classifyAiFailure(null, "Permintaan AI melebihi batas waktu maksimal."), {
    kind: "timeout",
    retryable: true,
  });
  assert.deepEqual(classifyAiFailure(401, "API key not valid"), { kind: "auth", retryable: false });
  assert.deepEqual(classifyAiFailure(400, "Konten tidak boleh kosong."), {
    kind: "bad_request",
    retryable: false,
  });
  assert.deepEqual(classifyAiFailure(null, "Respons AI kosong."), {
    kind: "invalid_response",
    retryable: false,
  });
});

test("AiRequestError carries status, code, and retryable flag (M-2)", () => {
  const transient = new AiRequestError("transient", 503, "lonjakan beban");
  assert.equal(transient.status, 503);
  assert.equal(transient.code, "transient");
  assert.equal(transient.retryable, true);
  const auth = new AiRequestError("auth", 401, "kunci tidak valid");
  assert.equal(auth.retryable, false);
  const bad = new AiRequestError("bad_request", 400, "input kosong");
  assert.equal(bad.retryable, false);
});

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("fetchAiWithRetry succeeds after a 503 then returns the good response (M-2, M-3)", async () => {
  let calls = 0;
  const fetchFn = async (): Promise<Response> => {
    calls += 1;
    if (calls === 1) return jsonResponse(503, { error: "overloaded" });
    return jsonResponse(200, { ok: true });
  };
  const res = await fetchAiWithRetry("/api/ai/grade-flashcard", { method: "POST" }, {
    fetchFn,
    delayForAttempt: () => 0,
  });
  assert.equal(res.ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(await res.json(), { ok: true });
});

test("fetchAiWithRetry returns the final response when all attempts fail (M-2, M-3)", async () => {
  let calls = 0;
  const fetchFn = async (): Promise<Response> => {
    calls += 1;
    return jsonResponse(503, { error: "Layanan Google Gemini sedang mengalami lonjakan beban (503)." });
  };
  const res = await fetchAiWithRetry("/api/ai/grade-flashcard", { method: "POST" }, {
    fetchFn,
    maxAttempts: 3,
    delayForAttempt: () => 0,
  });
  assert.equal(res.status, 503);
  assert.equal(calls, 3);
  const body = await res.json();
  assert.match(String(body.error), /503/);
});

test("fetchAiWithRetry never retries permanent errors (M-2, M-3)", async () => {
  let calls = 0;
  const fetchFn = async (): Promise<Response> => {
    calls += 1;
    return jsonResponse(400, { error: "Konten tidak boleh kosong." });
  };
  const res = await fetchAiWithRetry("/api/ai/generate-flashcards", { method: "POST" }, {
    fetchFn,
    maxAttempts: 3,
    delayForAttempt: () => 0,
  });
  assert.equal(res.status, 400);
  assert.equal(calls, 1);
});

test("fetchAiWithRetry throws a typed timeout error after network failures (M-3)", async () => {
  let calls = 0;
  const fetchFn = async (): Promise<Response> => {
    calls += 1;
    throw new TypeError("fetch failed");
  };
  await assert.rejects(
    fetchAiWithRetry("/api/ai/generate-flashcards", { method: "POST" }, {
      fetchFn,
      maxAttempts: 2,
      delayForAttempt: () => 0,
    }),
    (err: unknown) => {
      assert.ok(err instanceof AiRequestError);
      assert.equal((err as AiRequestError).retryable, true);
      return true;
    }
  );
  assert.equal(calls, 2);
});

test("fetchAiWithRetry does not retry when the caller cancels (M-2, M-3)", async () => {
  let calls = 0;
  const controller = new AbortController();
  controller.abort();
  const fetchFn = async (_url: string, init?: RequestInit): Promise<Response> => {
    calls += 1;
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    return jsonResponse(200, {});
  };
  await assert.rejects(
    fetchAiWithRetry("/api/ai/grade-flashcard", { method: "POST", signal: controller.signal }, {
      fetchFn,
      maxAttempts: 3,
      delayForAttempt: () => 0,
    }),
    (err: unknown) => err instanceof DOMException && err.name === "AbortError"
  );
  assert.equal(calls, 0);
});

test("fetchAiWithRetry treats an empty 200 body as success at the transport level (M-3)", async () => {
  // Respons kosong dari model ditangani server (AiRequestError invalid_response),
  // tetapi transport tidak boleh menganggapnya gagal secara diam-diam.
  const fetchFn = async (): Promise<Response> => new Response("", { status: 200 });
  const res = await fetchAiWithRetry("/api/ai/generate-flashcards", { method: "POST" }, {
    fetchFn,
    delayForAttempt: () => 0,
  });
  assert.equal(res.ok, true);
  assert.equal(await res.text(), "");
});
