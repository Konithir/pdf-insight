import { type Analysis, AnalysisSchema, type ModelOutput, type Page } from '../../shared/schema';
import { UserError } from './errors';
import {
  containsCurrency,
  containsDate,
  containsName,
  findAmounts,
  findSourcePage,
  hasMoney,
  hasUnsupportedAmount,
  isCurrencyCode,
  normalize,
} from './evidence';

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** Opis z tyloma zmyślonymi kwotami, że nie da się go naprawić. Warto zapytać model jeszcze raz. */
export class UnverifiedError extends UserError {}

export interface Source {
  fileName: string;
  pageCount: number;
  /** Te same strony, które dostał model. */
  pages: readonly Page[];
  warnings: readonly string[];
}

/**
 * Zamienia odpowiedź modelu w wynik dla użytkownika. Zostają tylko kwoty, daty i nazwy,
 * które stoją w dokumencie. Działa w przeglądarce, bo darmowy Worker ma 10 ms procesora.
 */
export function verifyAnalysis(output: ModelOutput, source: Source): Analysis {
  const pages = source.pages.map((page) => ({ ...page, amounts: findAmounts(page.text) }));
  const wholeText = pages.map((page) => page.text).join('\n');
  const allAmounts = pages.flatMap((page) => page.amounts);

  const amounts = output.amounts.flatMap(({ value, currency, context, quote }) => {
    if (!isCurrencyCode(currency) || !containsCurrency(wholeText, currency)) return [];
    const sourcePage = findSourcePage(pages, quote, (page) =>
      hasMoney(page.amounts, value, currency),
    );
    return sourcePage === null ? [] : [{ value, currency, context, sourcePage }];
  });
  const dates = output.dates.flatMap(({ date, context, quote }) => {
    const sourcePage = findSourcePage(pages, quote, (page) => containsDate(page.text, date));
    return sourcePage === null ? [] : [{ date, context, sourcePage }];
  });
  const isSupported = (sentence: string) => !hasUnsupportedAmount(sentence, allAmounts);
  const sentences = uniqueBy(output.summarySentences, normalize).filter(isSupported);
  const keyPoints = uniqueBy(output.keyPoints, normalize).filter(isSupported);
  if (sentences.length < 3 || keyPoints.length < 3) {
    throw new UnverifiedError(
      'Model podał w opisie powtórzenia albo kwoty, których nie ma w dokumencie. Spróbuj ponownie.',
    );
  }

  const isNameSupported = (name: string) => containsName(wholeText, name);
  const { document } = output;
  const hasDate = document.date !== null && containsDate(wholeText, document.date);
  const rejected =
    output.amounts.length -
    amounts.length +
    (output.dates.length - dates.length) +
    (output.summarySentences.length - sentences.length) +
    (output.keyPoints.length - keyPoints.length) +
    [...output.organizations, ...output.people].filter((name) => !isNameSupported(name)).length +
    (document.date !== null && !hasDate ? 1 : 0);
  const warnings = [...source.warnings];
  if (rejected > 0) {
    warnings.push(
      `Pominięto fragmenty odpowiedzi AI, których nie udało się potwierdzić w dokumencie (${rejected}).`,
    );
  }

  const names = (items: readonly string[]) => uniqueBy(items, normalize).filter(isNameSupported);
  return AnalysisSchema.parse({
    document: {
      fileName: source.fileName,
      pages: source.pageCount,
      ...document,
      date: hasDate ? document.date : null,
    },
    summary: sentences.join(' '),
    keyPoints,
    entities: { organizations: names(output.organizations), people: names(output.people) },
    amounts: uniqueBy(amounts, (a) => `${a.value}|${a.currency}|${normalize(a.context)}`),
    dates: uniqueBy(dates, (d) => `${d.date}|${normalize(d.context)}`).sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    keywords: uniqueBy(output.keywords, normalize),
    warnings,
  } satisfies Analysis);
}
