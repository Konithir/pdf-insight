import { describe, expect, it } from 'vitest';
import { analyze, splitIntoChunks } from '../worker/src/analyze';
import { ModelOutputError, parseModelResponse } from '../worker/src/llm';
import { modelOutput, pages } from './fixtures';

/** Zastępuje model: zwraca kolejne odpowiedzi i zapamiętuje prompty. Fakty i opis to 2 pytania. */
function fakeModel(...answers: unknown[]) {
  const prompts: string[] = [];
  const run = async ({ user }: { user: string }) => {
    prompts.push(user);
    return { response: answers[Math.min(prompts.length, answers.length) - 1] };
  };
  return { run, prompts };
}

describe('analyze', () => {
  it('pyta równolegle o fakty i o opis, a potem łączy odpowiedzi', async () => {
    const { run, prompts } = fakeModel(modelOutput);
    await expect(analyze(pages, run)).resolves.toEqual(modelOutput);
    expect(prompts).toHaveLength(2);
  });

  it('ponawia raz po błędnej odpowiedzi', async () => {
    const { run, prompts } = fakeModel({ zly: true }, modelOutput);
    await expect(analyze(pages, run)).resolves.toBeDefined();
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toContain('Poprzednia odpowiedź była błędna');
  });

  it('po drugiej błędnej odpowiedzi zgłasza błąd', async () => {
    const { run, prompts } = fakeModel({ zly: true });
    await expect(analyze(pages, run)).rejects.toBeInstanceOf(ModelOutputError);
    expect(prompts).toHaveLength(4);
  });

  it('długi dokument dzieli na części i scala opisy osobnym wywołaniem', async () => {
    const long = [...pages, { page: 3, text: 'Załącznik. '.repeat(6000) }];
    const { run, prompts } = fakeModel(modelOutput);
    const result = await analyze(long, run);
    expect(prompts).toHaveLength(splitIntoChunks(long).length * 2 + 1);
    expect(result.amounts).toHaveLength(modelOutput.amounts.length * splitIntoChunks(long).length);
  });
});

describe('splitIntoChunks', () => {
  it('nie gubi tekstu i pilnuje limitu', () => {
    const input = [
      { page: 1, text: 'a'.repeat(7) },
      { page: 2, text: 'b'.repeat(25) },
    ];
    const chunks = splitIntoChunks(input, 10);
    const sizes = chunks.map((chunk) => chunk.reduce((sum, page) => sum + page.text.length, 0));
    expect(Math.max(...sizes)).toBeLessThanOrEqual(10);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(32);
  });
});

describe('parseModelResponse', () => {
  it('czyta obiekt, tekst w bloku ```json i format OpenAI', () => {
    const text = '```json\n{"a":1}\n```';
    expect(parseModelResponse({ response: { a: 1 } })).toEqual({ a: 1 });
    expect(parseModelResponse({ response: text })).toEqual({ a: 1 });
    expect(parseModelResponse({ choices: [{ message: { content: text } }] })).toEqual({ a: 1 });
  });

  it('zgłasza odpowiedź bez JSON', () => {
    expect(() => parseModelResponse({ response: 'Nie wiem' })).toThrow(ModelOutputError);
  });
});
