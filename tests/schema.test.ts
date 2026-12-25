import { describe, expect, it } from 'vitest';
import { AnalysisSchema, AnalyzeRequestSchema, LIMITS, ModelOutputSchema } from '../shared/schema';
import { toContract } from '../worker/src/llm';
import { analysis, modelOutput } from './fixtures';

describe('AnalysisSchema', () => {
  it('przyjmuje kompletny wynik', () => {
    expect(AnalysisSchema.safeParse(analysis).success).toBe(true);
  });

  it('przyjmuje brak informacji jako null i puste listy', () => {
    const sparse = {
      ...analysis,
      document: { ...analysis.document, date: null, title: null },
      entities: { organizations: [], people: [] },
      amounts: [],
      dates: [],
    };
    expect(AnalysisSchema.safeParse(sparse).success).toBe(true);
  });

  it.each([
    ['typ spoza listy', { document: { ...analysis.document, type: 'list' } }],
    ['data w polskim zapisie', { document: { ...analysis.document, date: '12.03.2026' } }],
    ['data, która nie istnieje', { document: { ...analysis.document, date: '2026-02-30' } }],
    ['język poza ISO 639-1', { document: { ...analysis.document, language: 'polski' } }],
    ['za mało ustaleń', { keyPoints: ['jedno'] }],
    ['za dużo ustaleń', { keyPoints: Array.from({ length: 8 }, (_, i) => `punkt ${i}`) }],
    ['puste podsumowanie', { summary: '  ' }],
    ['brak pola', { keywords: undefined }],
    ['kwota jako tekst', { amounts: [{ ...analysis.amounts[0], value: '100' }] }],
    ['waluta spoza ISO 4217', { amounts: [{ ...analysis.amounts[0], currency: 'zł' }] }],
  ])('odrzuca: %s', (_name, change) => {
    expect(AnalysisSchema.safeParse({ ...analysis, ...change }).success).toBe(false);
  });
});

describe('ModelOutputSchema', () => {
  it('wymaga od 3 do 5 zdań podsumowania', () => {
    const withSentences = (count: number) => ({
      ...modelOutput,
      summarySentences: Array.from({ length: count }, () => 'Zdanie.'),
    });
    expect([2, 3, 5, 6].map((n) => ModelOutputSchema.safeParse(withSentences(n)).success)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

describe('AnalyzeRequestSchema', () => {
  it('odrzuca dokument bez tekstu i dokument ponad limit', () => {
    const request = (text: string) => ({ pages: [{ page: 1, text }] });
    expect(AnalyzeRequestSchema.safeParse(request('Treść')).success).toBe(true);
    expect(AnalyzeRequestSchema.safeParse(request('  ')).success).toBe(false);
    expect(AnalyzeRequestSchema.safeParse(request('a'.repeat(LIMITS.totalChars + 1))).success).toBe(
      false,
    );
  });
});

describe('schemat dla modelu', () => {
  it('nie łączy `format` z `pattern`, bo Workers AI odrzuca takie zapytanie', () => {
    const json = JSON.stringify(toContract(ModelOutputSchema).jsonSchema);
    expect(json).toContain('"pattern"');
    expect(json).not.toContain('"format"');
  });
});
