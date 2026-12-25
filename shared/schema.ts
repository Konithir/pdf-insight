import { z } from 'zod';

/**
 * Jedno źródło prawdy o formacie danych. Korzysta z niego i przeglądarka, i Worker.
 *
 * - ModelOutputSchema: odpowiedź modelu i Workera (z cytatami jako dowodem),
 * - AnalysisSchema: to, co widzi użytkownik i co trafia do pliku JSON.
 */

export const LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  pages: 300,
  /** Limit całego tekstu przyjmowanego przez API. */
  totalChars: 240_000,
} as const;

const isoDate = z.iso.date();
const nonEmpty = z.string().trim().min(1);

export const DocumentTypeSchema = z.enum(['faktura', 'umowa', 'oferta', 'raport', 'inne']);

export const PageSchema = z.object({
  page: z.number().int().positive(),
  text: z.string(),
});

export const AnalyzeRequestSchema = z.object({
  pages: z
    .array(PageSchema)
    .min(1)
    .max(LIMITS.pages)
    .refine(
      (pages) => pages.reduce((sum, page) => sum + page.text.length, 0) <= LIMITS.totalChars,
      'Dokument jest za długi.',
    )
    .refine((pages) => pages.some((page) => page.text.trim() !== ''), 'Dokument nie ma tekstu.'),
});

/** Zdania osobno, bo liczenia zdań w tekście psują skróty w rodzaju „sp. z o.o.”. */
const summarySentences = z.array(nonEmpty).min(3).max(5);
const keyPoints = z.array(nonEmpty).min(3).max(7);
const languageNames = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
const language = z
  .string()
  .regex(/^[a-z]{2}$/)
  .refine((code) => languageNames.of(code) !== undefined, 'Nieznany kod języka.');

const ModelDocumentSchema = z.object({
  language,
  type: DocumentTypeSchema,
  title: nonEmpty.nullable(),
  date: isoDate.nullable(),
});

export const ModelOutputSchema = z.object({
  document: ModelDocumentSchema,
  summarySentences,
  keyPoints,
  organizations: z.array(nonEmpty),
  people: z.array(nonEmpty),
  amounts: z.array(
    z.object({
      value: z.number(),
      currency: z.string().regex(/^[A-Z]{3}$/),
      context: nonEmpty,
      quote: nonEmpty,
    }),
  ),
  dates: z.array(z.object({ date: isoDate, context: nonEmpty, quote: nonEmpty })),
  keywords: z.array(nonEmpty),
});

/** Dwa zadania dla modelu, wykonywane równolegle: wypisanie faktów i opisanie dokumentu. */
export const FactsSchema = ModelOutputSchema.pick({
  organizations: true,
  people: true,
  amounts: true,
  dates: true,
});
export const DescriptionSchema = ModelOutputSchema.pick({
  document: true,
  summarySentences: true,
  keyPoints: true,
  keywords: true,
});

export const AmountSchema = z.object({
  value: z.number(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  context: nonEmpty,
  sourcePage: z.number().int().positive(),
});

export const DateSchema = z.object({
  date: isoDate,
  context: nonEmpty,
  sourcePage: z.number().int().positive(),
});

/** Wynik dla użytkownika. Nazwę pliku i liczbę stron dopisuje przeglądarka, model ich nie zna. */
export const AnalysisSchema = z.object({
  document: ModelDocumentSchema.extend({
    fileName: nonEmpty,
    pages: z.number().int().positive(),
  }),
  summary: nonEmpty,
  keyPoints,
  entities: z.object({ organizations: z.array(nonEmpty), people: z.array(nonEmpty) }),
  amounts: z.array(AmountSchema),
  dates: z.array(DateSchema),
  keywords: z.array(nonEmpty),
  warnings: z.array(nonEmpty),
});

export const ApiErrorSchema = z.object({
  error: z.object({ code: nonEmpty, message: nonEmpty }),
});

export type Page = z.infer<typeof PageSchema>;
export type ModelOutput = z.infer<typeof ModelOutputSchema>;
export type Description = z.infer<typeof DescriptionSchema>;
export type Analysis = z.infer<typeof AnalysisSchema>;
