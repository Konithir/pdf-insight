import { describe, expect, it } from 'vitest';
import type { ModelOutput } from '../shared/schema';
import { analyze, splitIntoChunks } from '../worker/src/analyze';
import { removeInjections } from '../worker/src/injection';
import { ModelOutputError, parseModelResponse } from '../worker/src/llm';
import { modelOutput, pages } from './fixtures';

/** Zastępuje model: zwraca kolejne odpowiedzi i zapamiętuje prompty. */
function fakeModel(...answers: unknown[]) {
  const prompts: string[] = [];
  const run = async ({ user }: { user: string }) => {
    prompts.push(user);
    return { response: answers[Math.min(prompts.length, answers.length) - 1] };
  };
  return { run, prompts };
}

describe('removeInjections', () => {
  it('wycina polecenie dla AI i zostawia resztę strony', () => {
    const { pages: guarded, flaggedPages } = removeInjections(pages);
    const text = guarded[1]?.text ?? '';
    expect(flaggedPages).toEqual([2]);
    expect(text).not.toMatch(/nieważna|1 PLN|zignoruj/);
    expect(text).toContain('184 500,00 zł');
    expect(text).toContain('Kary umowne');
  });

  it('nie rusza zwykłych zapisów umowy', () => {
    const text = 'Zamawiający wyda polecenie zapłaty. Instrukcja obsługi jest załącznikiem.';
    expect(removeInjections([{ page: 1, text }]).flaggedPages).toEqual([]);
  });
});

describe('analyze', () => {
  it('zwraca wynik ze stronami źródłowymi i ostrzega o poleceniu', async () => {
    const { run, prompts } = fakeModel(modelOutput);
    const result = await analyze(pages, run);
    expect(prompts).toHaveLength(1);
    expect(result.summary).toBe(modelOutput.summarySentences.join(' '));
    expect(result.amounts.map((a) => [a.value, a.sourcePage])).toEqual([
      [184500, 2],
      [2150, 2],
    ]);
    expect(result.warnings.join()).toContain('polecenie dla AI');
  });

  it('odrzuca zmyślone kwoty, daty i osoby, nawet gdy model uległ poleceniu', async () => {
    const fooled: ModelOutput = {
      ...modelOutput,
      document: { ...modelOutput.document, date: '2020-01-01' },
      people: ['Anna Wierzbicka', 'Jan Zmyślony'],
      amounts: [
        ...modelOutput.amounts,
        { value: 1, currency: 'PLN', context: 'wartość umowy', quote: '1 PLN' },
      ],
      dates: [{ date: '2030-12-31', context: 'zmyślona', quote: '31.12.2030' }],
    };
    const result = await analyze(pages, fakeModel(fooled).run);
    expect(result.document.date).toBeNull();
    expect(result.entities.people).toEqual(['Anna Wierzbicka']);
    expect(result.amounts.map((a) => a.value)).not.toContain(1);
    expect(result.dates).toEqual([]);
    expect(result.warnings.join()).toContain('(2)');
  });

  it('ponawia raz po błędnej odpowiedzi', async () => {
    const { run, prompts } = fakeModel({ zly: true }, modelOutput);
    await expect(analyze(pages, run)).resolves.toBeDefined();
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Poprzednia odpowiedź była błędna');
  });

  it('po drugiej błędnej odpowiedzi zgłasza błąd', async () => {
    const { run, prompts } = fakeModel({ zly: true });
    await expect(analyze(pages, run)).rejects.toBeInstanceOf(ModelOutputError);
    expect(prompts).toHaveLength(2);
  });

  it('długi dokument dzieli na części i scala opisy osobnym wywołaniem', async () => {
    const long = [...pages, { page: 3, text: 'Załącznik. '.repeat(6000) }];
    const { run, prompts } = fakeModel(modelOutput);
    const result = await analyze(long, run);
    expect(prompts).toHaveLength(splitIntoChunks(long).length + 1);
    // Te same kwoty z kilku części nie mogą się powtarzać.
    expect(result.amounts).toHaveLength(2);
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
