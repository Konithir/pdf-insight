import { AnalyzeRequestSchema, LIMITS } from '../../shared/schema';
import { analyze } from './analyze';
import { ModelOutputError, type RunModel } from './llm';
import type { Prompt } from './prompts';

export interface Env {
  AI: Pick<Ai, 'run'>;
  RATE_LIMITER: RateLimit;
  /** Dozwolone adresy demo, po przecinku. */
  ALLOWED_ORIGINS: string;
}

/** Polskie znaki zajmują w UTF-8 do 2 bajtów, reszta to zapas na składnię JSON. */
const MAX_BODY_BYTES = LIMITS.totalChars * 3;
const DEADLINE_MS = 27_000;
/** Po tym czasie zostaje jeszcze szansa dla modelu zapasowego. */
const MODEL_TIMEOUT_MS = 12_000;

const toInput = ({ system, user }: Prompt, jsonSchema: Record<string, unknown>) => ({
  messages: [
    { role: 'system' as const, content: system },
    { role: 'user' as const, content: user },
  ],
  response_format: {
    type: 'json_schema' as const,
    json_schema: { name: 'analiza', schema: jsonSchema },
  },
  temperature: 0.1,
  max_completion_tokens: 4000,
});

/**
 * Modele w kolejności prób. Pierwszy odpowiada zwykle w 3-9 s, zapasowy w 15-20 s.
 * Oba mają ograniczone rozumowanie: zużyłoby czas i tokeny, a zadanie to odczyt danych.
 */
const MODELS = [
  (ai: Env['AI'], input: ReturnType<typeof toInput>) =>
    ai.run('@cf/openai/gpt-oss-20b', { ...input, reasoning_effort: 'low' }),
  (ai: Env['AI'], input: ReturnType<typeof toInput>) =>
    ai.run('@cf/zai-org/glm-4.7-flash', {
      ...input,
      chat_template_kwargs: { enable_thinking: false },
    }),
];

class TimeoutError extends Error {}

const splitList = (value: string) => value.split(',').map((item) => item.trim());

function withDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError()), Math.max(0, deadline - Date.now()));
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Gdy model zawiedzie lub milczy zbyt długo, pyta następny. */
function createRunner(env: Env, deadline: number): RunModel {
  return async (prompt, jsonSchema) => {
    const input = toInput(prompt, jsonSchema);
    let lastError: unknown;
    for (const ask of MODELS) {
      if (Date.now() >= deadline) break;
      try {
        return await withDeadline(
          ask(env.AI, input),
          Math.min(deadline, Date.now() + MODEL_TIMEOUT_MS),
        );
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new TimeoutError();
  };
}

function describeError(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof TimeoutError) {
    return {
      status: 504,
      code: 'timeout',
      message: 'Analiza trwała zbyt długo. Spróbuj ponownie albo wgraj krótszy dokument.',
    };
  }
  if (error instanceof ModelOutputError) {
    return {
      status: 502,
      code: 'invalid_model_output',
      message: 'Model dwa razy zwrócił niepoprawne dane. Spróbuj ponownie.',
    };
  }
  return {
    status: 503,
    code: 'model_unavailable',
    message: 'Usługa AI jest niedostępna albo wyczerpał się dzienny limit. Spróbuj później.',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = splitList(env.ALLOWED_ORIGINS).includes(origin);
    const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
    if (allowed) headers.set('Access-Control-Allow-Origin', origin);

    const fail = (status: number, code: string, message: string) =>
      Response.json({ error: { code, message } }, { status, headers });

    if (!allowed) return fail(403, 'forbidden_origin', 'Niedozwolone źródło żądania.');
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'POST');
      headers.set('Access-Control-Allow-Headers', 'Content-Type');
      headers.set('Access-Control-Max-Age', '86400');
      return new Response(null, { status: 204, headers });
    }
    if (new URL(request.url).pathname !== '/analyze') {
      return fail(404, 'not_found', 'Nie ma takiego adresu.');
    }
    if (request.method !== 'POST') {
      return fail(405, 'method_not_allowed', 'Dozwolona jest tylko metoda POST.');
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await env.RATE_LIMITER.limit({ key: ip })).success) {
      return fail(429, 'rate_limited', 'Za dużo analiz w krótkim czasie. Odczekaj minutę.');
    }

    // Brak Content-Length też odrzucamy, żeby nie czytać treści o nieznanym rozmiarze.
    const length = Number(request.headers.get('Content-Length') ?? Number.NaN);
    if (!(length <= MAX_BODY_BYTES)) {
      return fail(413, 'too_large', 'Dokument ma za dużo tekstu.');
    }

    const body = AnalyzeRequestSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      const message = body.error.issues[0]?.message ?? 'Niepoprawne dane.';
      return fail(400, 'invalid_request', message);
    }

    try {
      const run = createRunner(env, Date.now() + DEADLINE_MS);
      return Response.json(await analyze(body.data.pages, run), { headers });
    } catch (error) {
      // Do logów trafia typ błędu, nigdy treść dokumentu.
      console.error('analyze_failed', error instanceof Error ? error.name : 'unknown');
      const { status, code, message } = describeError(error);
      return fail(status, code, message);
    }
  },
};
