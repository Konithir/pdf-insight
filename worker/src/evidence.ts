import type { Page } from '../../shared/schema';

/**
 * Sprawdzanie, czy to, co podał model, naprawdę stoi w dokumencie.
 * Wartości bez pokrycia w tekście są odrzucane, niczego nie „poprawiamy”.
 */

const MONTHS: readonly (readonly string[])[] = [
  ['stycznia', 'styczeń', 'january', 'januar'],
  ['lutego', 'luty', 'february', 'februar'],
  ['marca', 'marzec', 'march', 'märz'],
  ['kwietnia', 'kwiecień', 'april'],
  ['maja', 'maj', 'may', 'mai'],
  ['czerwca', 'czerwiec', 'june', 'juni'],
  ['lipca', 'lipiec', 'july', 'juli'],
  ['sierpnia', 'sierpień', 'august'],
  ['września', 'wrzesień', 'september'],
  ['października', 'październik', 'october', 'oktober'],
  ['listopada', 'listopad', 'november'],
  ['grudnia', 'grudzień', 'december', 'dezember'],
];

const CURRENCY_MARKS: Readonly<Record<string, readonly string[]>> = {
  PLN: ['pln', 'zł'],
  EUR: ['eur', '€'],
  USD: ['usd', '$'],
  GBP: ['gbp', '£'],
  CHF: ['chf'],
  CZK: ['czk', 'kč'],
};

/** Małe litery, zwykłe spacje, bez łamania wierszy i dzielenia wyrazów. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\u00ad/g, '')
    .replace(/[\s\u00a0\u202f\u2009]+/g, ' ')
    .trim();
}

/** 184500 pasuje do „184 500,00”, „184.500” i „184500”, ale nie do „1184500”. */
function digitsPattern(value: number): string {
  const [integer = '0', fraction = '00'] = Math.abs(value).toFixed(2).split('.');
  const groups = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ').split(' ');
  const decimals =
    fraction === '00'
      ? '(?:[.,]0{1,2})?'
      : fraction.endsWith('0')
        ? `[.,]${fraction[0] ?? ''}0?`
        : `[.,]${fraction}`;
  return `(?<!\\d|\\d[.,])${groups.join("[ .,']?")}${decimals}(?![.,]?\\d)`;
}

const SCALES: readonly (readonly [number, string])[] = [
  [1_000, 'tys|thousand|k\\b'],
  [1_000_000, 'mln|mio|million'],
  [1_000_000_000, 'mld|billion'],
];
const ANY_SCALE = SCALES.map(([, unit]) => unit).join('|');

/** Wzorce zapisu kwoty: pełny („4 200 000”) i skrócony („4,2 mln”). */
function amountPatterns(value: number): string[] {
  const short = SCALES.filter(
    ([scale]) =>
      Math.abs(value) >= scale && Number.isInteger(Math.round((value / scale) * 1e6) / 1e4),
  ).map(([scale, unit]) => `${digitsPattern(value / scale)} ?(?:${unit})[a-z]*\\.?`);
  // „4,2 mln zł” nie może potwierdzić kwoty 4,20 zł.
  return [`${digitsPattern(value)}(?! ?(?:${ANY_SCALE}))`, ...short];
}

export function containsAmount(text: string, value: number): boolean {
  const source = normalize(text);
  return amountPatterns(value).some((pattern) => new RegExp(pattern).test(source));
}

const currencyMarks = (currency: string) => CURRENCY_MARKS[currency] ?? [currency.toLowerCase()];

export function containsCurrency(text: string, currency: string): boolean {
  const source = normalize(text);
  return currencyMarks(currency).some((mark) => source.includes(mark));
}

const marksPattern = (marks: readonly string[]) => marks.join('|').replaceAll('$', '\\$');

/**
 * Kwota w podanej walucie. Waluta obok liczby musi się zgadzać. Liczba bez waluty (np. w tabeli)
 * wystarcza tylko dla większych kwot, bo małe bywają numerami punktów i dniami miesiąca.
 */
export function containsMoney(text: string, value: number, currency: string): boolean {
  const source = normalize(text);
  const own = marksPattern(currencyMarks(currency));
  const any = marksPattern([...Object.values(CURRENCY_MARKS).flat(), currency.toLowerCase()]);
  const allowBare = Math.abs(value) >= 1000 || !Number.isInteger(value);

  return amountPatterns(value).some((amount) => {
    const patterns = [`${amount} ?(?:${own})`, `(?:${own}) ?${amount}(?! ?(?:${any}))`];
    if (allowBare) patterns.push(`(?<!(?:${any}) ?)${amount}(?! ?(?:${any}))`);
    return patterns.some((pattern) => new RegExp(pattern).test(source));
  });
}

export function containsDate(text: string, isoDate: string): boolean {
  const source = normalize(text);
  const [year = '', month = '', day = ''] = isoDate.split('-');
  const d = Number(day);
  const m = Number(month);
  const names = (MONTHS[m - 1] ?? []).join('|');
  const patterns = [
    `(?<!\\d)${year}[-./]${month}[-./]${day}(?!\\d)`,
    `(?<!\\d)0?${d}[-./ ]{1,2}0?${m}[-./ ]{1,2}${year}(?!\\d)`,
    `(?<!\\d)0?${d}(?:\\.|st|nd|rd|th)? (?:${names}),? ${year}`,
    `(?:${names}) 0?${d}(?:st|nd|rd|th)?,? ${year}`,
  ];
  return patterns.some((pattern) => new RegExp(pattern).test(source));
}

/** To samo słowo albo ten sam rdzeń: „Anna” pasuje do „Annę”. */
function sameWord(word: string, part: string): boolean {
  if (word === part) return true;
  if (part.length < 4) return false;
  const stem = part.slice(0, Math.max(3, part.length - 2));
  return word.startsWith(stem) && Math.abs(word.length - part.length) <= 3;
}

/**
 * Nazwa jest potwierdzona, gdy wszystkie jej słowa stoją blisko siebie. Bez tego z „Anny Nowak”
 * i „Jana Kowalskiego” dałoby się złożyć nieistniejącą „Annę Kowalską”.
 */
export function containsName(text: string, name: string): boolean {
  const words = normalize(text).match(/[\p{L}\d]+/gu) ?? [];
  const parts = normalize(name).match(/[\p{L}\d]+/gu) ?? [];
  if (parts.length === 0) return false;
  return words.some((_, start) => {
    const nearby = words.slice(start, start + parts.length);
    return parts.every((part) => nearby.some((word) => sameWord(word, part)));
  });
}

/** Strona, z której pochodzi wartość: najpierw ta z cytatem, potem pierwsza pasująca. */
export function findSourcePage(
  pages: readonly Page[],
  quote: string,
  matches: (text: string) => boolean,
): number | null {
  const needle = normalize(quote);
  const quoted = pages.find((page) => normalize(page.text).includes(needle) && matches(page.text));
  return (quoted ?? pages.find((page) => matches(page.text)))?.page ?? null;
}
