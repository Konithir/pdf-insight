import {
  type ApiResult,
  ApiResultSchema,
  type MergeOutput,
  MergeOutputSchema,
  type ModelOutput,
  ModelOutputSchema,
  type Page,
} from '../../shared/schema';
import {
  containsCurrency,
  containsDate,
  containsMoney,
  containsName,
  findSourcePage,
  normalize,
} from './evidence';
import { removeInjections } from './injection';
import { askForJson, type RunModel } from './llm';
import { extractionPrompt, mergePrompt } from './prompts';

/** Tyle znaków mieści się w jednym wywołaniu; 12 stron umowy to około połowy. */
export const CHUNK_CHARS = 60_000;

/** Dzieli dokument na granicach stron, a zbyt długą stronę na kawałki. */
export function splitIntoChunks(pages: readonly Page[], maxChars = CHUNK_CHARS): Page[][] {
  const chunks: Page[][] = [];
  let current: Page[] = [];
  let size = 0;

  for (const { page, text } of pages) {
    for (let start = 0; start < text.length; start += maxChars) {
      const piece = text.slice(start, start + maxChars);
      if (current.length > 0 && size + piece.length > maxChars) {
        chunks.push(current);
        current = [];
        size = 0;
      }
      current.push({ page, text: piece });
      size += piece.length;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function verifyFacts(parts: readonly ModelOutput[], pages: readonly Page[]) {
  const wholeText = pages.map((page) => page.text).join('\n');
  const claimedAmounts = parts.flatMap((part) => part.amounts);
  const claimedDates = parts.flatMap((part) => part.dates);

  const amounts = claimedAmounts.flatMap(({ value, currency, context, quote }) => {
    if (!containsCurrency(wholeText, currency)) return [];
    const sourcePage = findSourcePage(pages, quote, (text) => containsMoney(text, value, currency));
    return sourcePage === null ? [] : [{ value, currency, context, sourcePage }];
  });
  const dates = claimedDates.flatMap(({ date, context, quote }) => {
    const sourcePage = findSourcePage(pages, quote, (text) => containsDate(text, date));
    return sourcePage === null ? [] : [{ date, context, sourcePage }];
  });
  const names = (pick: (part: ModelOutput) => string[]) =>
    uniqueBy(parts.flatMap(pick), normalize).filter((name) => containsName(wholeText, name));

  return {
    amounts: uniqueBy(amounts, (a) => `${a.value}|${a.currency}|${normalize(a.context)}`),
    dates: uniqueBy(dates, (d) => `${d.date}|${normalize(d.context)}`).sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    organizations: names((part) => part.organizations),
    people: names((part) => part.people),
    rejected: claimedAmounts.length + claimedDates.length - amounts.length - dates.length,
    hasDate: (date: string) => containsDate(wholeText, date),
  };
}

export async function analyze(pages: readonly Page[], run: RunModel): Promise<ApiResult> {
  const guarded = removeInjections(pages);
  const chunks = splitIntoChunks(guarded.pages);
  const parts = await Promise.all(
    chunks.map((chunk) => askForJson(run, extractionPrompt(chunk), ModelOutputSchema)),
  );

  const [first] = parts;
  if (!first) throw new Error('Brak tekstu do analizy.');
  const description: MergeOutput =
    parts.length === 1 ? first : await askForJson(run, mergePrompt(parts), MergeOutputSchema);

  const facts = verifyFacts(parts, guarded.pages);
  const { document } = description;

  const warnings: string[] = [];
  if (guarded.flaggedPages.length > 0) {
    warnings.push(
      `Dokument zawiera tekst, który wygląda na polecenie dla AI (strona ${guarded.flaggedPages.join(', ')}). Został pominięty.`,
    );
  }
  if (facts.rejected > 0) {
    warnings.push(
      `Odrzucono kwoty lub daty podane przez model, których nie ma w tekście (${facts.rejected}).`,
    );
  }

  return ApiResultSchema.parse({
    document: {
      ...document,
      date: document.date !== null && facts.hasDate(document.date) ? document.date : null,
    },
    summary: description.summarySentences.join(' '),
    keyPoints: description.keyPoints,
    entities: { organizations: facts.organizations, people: facts.people },
    amounts: facts.amounts,
    dates: facts.dates,
    keywords: uniqueBy(description.keywords, normalize),
    warnings,
  } satisfies ApiResult);
}
