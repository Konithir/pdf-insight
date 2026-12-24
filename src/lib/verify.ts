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

interface Source {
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
  const allAmounts = findAmounts(wholeText);

  const amounts = output.amounts.flatMap(({ value, currency, context, quote }) => {
    if (!containsCurrency(wholeText, currency)) return [];
    const sourcePage = findSourcePage(pages, quote, (page) =>
      hasMoney(page.amounts, value, currency),
    );
    return sourcePage === null ? [] : [{ value, currency, context, sourcePage }];
  });
  const dates = output.dates.flatMap(({ date, context, quote }) => {
    const sourcePage = findSourcePage(pages, quote, (page) => containsDate(page.text, date));
    return sourcePage === null ? [] : [{ date, context, sourcePage }];
  });
  const names = (items: readonly string[]) =>
    uniqueBy(items, normalize).filter((name) => containsName(wholeText, name));

  const isSupported = (sentence: string) => !hasUnsupportedAmount(sentence, allAmounts);
  const sentences = output.summarySentences.filter(isSupported);
  const keyPoints = output.keyPoints.filter(isSupported);
  if (sentences.length < 3 || keyPoints.length < 3) {
    throw new UserError(
      'Model podał w opisie kwoty, których nie ma w dokumencie. Spróbuj ponownie.',
    );
  }

  const rejected =
    output.amounts.length +
    output.dates.length +
    output.summarySentences.length +
    output.keyPoints.length -
    (amounts.length + dates.length + sentences.length + keyPoints.length);
  const warnings = [...source.warnings];
  if (rejected > 0) {
    warnings.push(
      `Pominięto fragmenty odpowiedzi AI, których nie udało się potwierdzić w dokumencie (${rejected}).`,
    );
  }

  const { document } = output;
  return AnalysisSchema.parse({
    document: {
      fileName: source.fileName,
      pages: source.pageCount,
      ...document,
      date: document.date !== null && containsDate(wholeText, document.date) ? document.date : null,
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
