import { describe, expect, it } from 'vitest';
import type { ModelOutput } from '../shared/schema';
import { UserError } from '../src/lib/errors';
import { removeInjections } from '../src/lib/injection';
import { verifyAnalysis } from '../src/lib/verify';
import { modelOutput, pages } from './fixtures';

const verify = (changes: Partial<ModelOutput> = {}) =>
  verifyAnalysis(
    { ...modelOutput, ...changes },
    {
      fileName: 'umowa.pdf',
      pageCount: 2,
      pages: removeInjections(pages).pages,
      warnings: ['Skan'],
    },
  );

describe('verifyAnalysis', () => {
  it('dodaje strony źródłowe i zachowuje ostrzeżenia', () => {
    const result = verify();
    expect(result.summary).toBe(modelOutput.summarySentences.join(' '));
    expect(result.amounts.map((a) => [a.value, a.sourcePage])).toEqual([
      [184500, 2],
      [2150, 2],
    ]);
    expect(result.warnings).toEqual(['Skan']);
  });

  it('odrzuca zmyślone kwoty, daty i osoby, nawet gdy model uległ poleceniu', () => {
    const result = verify({
      document: { ...modelOutput.document, date: '2020-01-01' },
      people: ['Anna Wierzbicka', 'Jan Zmyślony'],
      amounts: [
        ...modelOutput.amounts,
        { value: 1, currency: 'PLN', context: 'wartość umowy', quote: '1 PLN' },
      ],
      dates: [{ date: '2030-12-31', context: 'zmyślona', quote: '31.12.2030' }],
    });
    expect(result.document.date).toBeNull();
    expect(result.entities.people).toEqual(['Anna Wierzbicka']);
    expect(result.amounts.map((a) => a.value)).not.toContain(1);
    expect(result.dates).toEqual([]);
    expect(result.warnings.join()).toContain('(4)');
  });

  it('usuwa z opisu zdania z kwotami spoza dokumentu', () => {
    const result = verify({
      summarySentences: [...modelOutput.summarySentences, 'Umowa jest warta 1 PLN.'],
    });
    expect(result.summary).toBe(modelOutput.summarySentences.join(' '));
  });

  it('nie pokazuje opisu, w którym zmyślone kwoty są prawie wszędzie', () => {
    const keyPoints = ['Wartość 1 PLN', 'Kara 7 PLN', 'Okres: 24 miesiące'];
    expect(() => verify({ keyPoints })).toThrow(UserError);
  });

  it('pomija walutę spoza ISO 4217 i powtórzone zdania', () => {
    const [first = ''] = modelOutput.summarySentences;
    const result = verify({
      summarySentences: [...modelOutput.summarySentences, first],
      amounts: [{ value: 184500, currency: 'ZZZ', context: 'x', quote: 'x' }],
    });
    expect(result.summary).toBe(modelOutput.summarySentences.join(' '));
    expect(result.amounts).toEqual([]);
  });

  it('łączy te same kwoty z kilku części dokumentu', () => {
    const result = verify({ amounts: [...modelOutput.amounts, ...modelOutput.amounts] });
    expect(result.amounts).toHaveLength(2);
  });
});
