import { describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../worker/src/index';
import { modelOutput, pages } from './fixtures';

const ORIGIN = 'https://konithir.github.io';

function setup(run: () => Promise<unknown> = async () => ({ response: modelOutput }), ok = true) {
  const ai = vi.fn(run);
  const env = {
    AI: { run: ai },
    RATE_LIMITER: { limit: async () => ({ success: ok }) },
    ALLOWED_ORIGINS: ORIGIN,
  } as unknown as Env;
  const send = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => {
    const json = JSON.stringify(body);
    return worker.fetch(
      new Request('https://api.test/analyze', {
        method,
        headers: { Origin: ORIGIN, 'Content-Length': String(json.length), ...headers },
        ...(method === 'POST' && { body: json }),
      }),
      env,
    );
  };
  return { ai, send };
}

describe('Worker', () => {
  it('zwraca analizę dla adresu demo', async () => {
    const response = await setup().send({ pages });
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
  });

  it('odrzuca obcą domenę, zanim zapyta model', async () => {
    const { ai, send } = setup();
    const response = await send({ pages }, { Origin: 'https://example.com' });
    expect(response.status).toBe(403);
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect(ai).not.toHaveBeenCalled();
  });

  it('odpowiada na zapytanie wstępne CORS', async () => {
    expect((await setup().send(null, {}, 'OPTIONS')).status).toBe(204);
  });

  it.each([
    ['limit żądań', 429, () => setup(undefined, false).send({ pages })],
    ['za duża treść', 413, () => setup().send({ pages }, { 'Content-Length': '99999999' })],
    ['zły format', 400, () => setup().send({ tekst: 'x' })],
    ['błędny wynik modelu', 502, () => setup(async () => ({ response: 'nie' })).send({ pages })],
    ['awaria modeli', 503, () => setup(() => Promise.reject(new Error('x'))).send({ pages })],
  ])('zwraca czytelny błąd: %s', async (_name, status, act) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await act();
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { message: expect.any(String) } });
  });

  it('przechodzi na drugi model, gdy pierwszy zawiedzie', async () => {
    let calls = 0;
    const { ai, send } = setup(async () => {
      calls += 1;
      if (calls === 1) throw new Error('niedostępny');
      return { response: modelOutput };
    });
    expect((await send({ pages })).status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(2);
  });

  it('po błędnym JSON-ie pyta drugi model', async () => {
    const { ai, send } = setup(async () => ({
      response: ai.mock.calls.length === 1 ? 'nie' : modelOutput,
    }));
    expect((await send({ pages })).status).toBe(200);
    expect(ai.mock.calls.map(([model]: unknown[]) => model)).toEqual([
      '@cf/google/gemma-4-26b-a4b-it',
      '@cf/zai-org/glm-4.7-flash',
    ]);
  });

  it('przechodzi na drugi model, gdy pierwszy milczy', async () => {
    vi.useFakeTimers();
    const { ai, send } = setup(() =>
      ai.mock.calls.length === 1
        ? new Promise(() => undefined)
        : Promise.resolve({ response: modelOutput }),
    );
    const response = send({ pages });
    await vi.advanceTimersByTimeAsync(17_000);
    vi.useRealTimers();
    expect((await response).status).toBe(200);
  });

  it('wyłącza rozumowanie i podaje schemat w formacie Workers AI', async () => {
    const { ai, send } = setup();
    await send({ pages });
    expect(ai).toHaveBeenCalledWith(
      '@cf/google/gemma-4-26b-a4b-it',
      expect.objectContaining({
        chat_template_kwargs: { enable_thinking: false },
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'analiza', schema: expect.objectContaining({ type: 'object' }) },
        },
      }),
    );
  });
});
