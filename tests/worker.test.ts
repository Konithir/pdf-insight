import { describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../worker/src/index';
import { modelOutput, pages } from './fixtures';

const ORIGIN = 'https://konithir.github.io';
const MAIN = '@cf/openai/gpt-oss-20b';

function setup(
  run: (model: string) => Promise<unknown> = async () => ({ response: modelOutput }),
  ok = true,
) {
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

  /** Model główny robi to, co podano. Zapasowy odpowiada po 18 s, tak jak w pomiarach. */
  const withSlowBackup = (main: () => Promise<unknown>) =>
    setup((model) =>
      model === MAIN
        ? main()
        : new Promise((resolve) => setTimeout(resolve, 18_000, { response: modelOutput })),
    );

  it.each([
    ['zawiedzie', 18_000, () => Promise.reject(new Error('niedostępny'))],
    ['milczy', 26_000, () => new Promise(() => undefined)],
  ])('czeka na wolny model zapasowy, gdy główny %s', async (_name, time, main) => {
    vi.useFakeTimers();
    const response = withSlowBackup(main).send({ pages });
    await vi.advanceTimersByTimeAsync(time);
    vi.useRealTimers();
    expect((await response).status).toBe(200);
  });

  it('przyjmuje spóźnioną odpowiedź głównego modelu', async () => {
    vi.useFakeTimers();
    const response = withSlowBackup(
      () => new Promise((resolve) => setTimeout(resolve, 12_000, { response: modelOutput })),
    ).send({ pages });
    await vi.advanceTimersByTimeAsync(12_000);
    vi.useRealTimers();
    expect((await response).status).toBe(200);
  });

  it('kończy po 27 s, gdy milczą oba modele', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = setup(() => new Promise(() => undefined)).send({ pages });
    await vi.advanceTimersByTimeAsync(27_000);
    vi.useRealTimers();
    expect((await response).status).toBe(504);
  });

  it('nie uruchamia zapasowego modelu, gdy główny odpowiada na czas', async () => {
    const { ai, send } = setup();
    expect((await send({ pages })).status).toBe(200);
    expect(ai.mock.calls.map(([model]) => model)).toEqual([MAIN, MAIN]);
  });

  it('ogranicza rozumowanie i podaje schemat w formacie Workers AI', async () => {
    const { ai, send } = setup();
    await send({ pages });
    expect(ai).toHaveBeenCalledWith(
      MAIN,
      expect.objectContaining({
        reasoning_effort: 'low',
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'analiza', schema: expect.objectContaining({ type: 'object' }) },
        },
      }),
    );
  });
});
