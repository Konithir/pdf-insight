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

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

const CURRENCY_MARKS: Readonly<Record<string, readonly string[]>> = {
  PLN: ['pln', 'zł', 'zl'],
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

const SCALES: readonly (readonly [RegExp, number])[] = [
  [/^ ?(?:tys|thousand|k\b)/, 1_000],
  [/^ ?(?:mln|mio|mill?ion)/, 1_000_000],
  [/^ ?(?:mld|billion)/, 1_000_000_000],
];

const ALL_MARKS = Object.values(CURRENCY_MARKS).flat().join('|').replaceAll('$', '\\$');
/** Między liczbą a walutą bywa „,-”, „netto” albo kwota słownie w nawiasie. */
const CURRENCY_AFTER = new RegExp(
  `^(?:,-)?(?: ?(?:netto|brutto|\\([^)]{1,80}\\)))* ?(${ALL_MARKS}|[a-z]{3}\\b)`,
);
const CURRENCY_BEFORE = new RegExp(`(\\d ?)?(${ALL_MARKS}|\\b[a-z]{3})\\)?:? ?$`);

/** Liczba z grupami po trzy cyfry albo bez grup, do czterech miejsc po przecinku. */
const NUMBER = /(?<!\d|\d[.,])\d+(?:[ .,']\d{3})*(?:[.,]\d{1,4})?(?![.,]?\d)/g;

export interface FoundAmount {
  value: number;
  /** Zapis waluty stojący przy liczbie, np. „zł”. Brak oznacza liczbę bez waluty. */
  mark: string | null;
  hasDecimals: boolean;
}

const ISO_CODES = new Set(Intl.supportedValuesOf('currency').map((code) => code.toLowerCase()));
const isIsoCode = (mark: string) => ISO_CODES.has(mark);
const isKnownMark = (mark: string) =>
  Object.values(CURRENCY_MARKS).some((marks) => marks.includes(mark));
const sameMark = (a: string, b: string) =>
  a === b || Object.values(CURRENCY_MARKS).some((marks) => marks.includes(a) && marks.includes(b));

/** „1.234,56” to 1234.56, „1,234” to 1234, ale „0,125” to ułamek. */
function parseNumber(written: string): number {
  const decimals = /^0[.,](\d+)$/.exec(written) ?? /[.,](\d{1,2}|\d{4})$/.exec(written);
  const integer = decimals
    ? written.slice(0, written.length - (decimals[1] ?? '').length)
    : written;
  return Number(`${integer.replace(/\D/g, '')}.${decimals?.[1] ?? '0'}`);
}

/** Bez waluty „100 000 200 000” może być dwiema kolumnami tabeli, więc zwraca też części. */
function readings(written: string): string[] {
  const groups = written.split(' ');
  return groups.flatMap((group, start) =>
    start > 0 && group.startsWith('0')
      ? []
      : groups.slice(start).map((_, length) => groups.slice(start, start + length + 1).join(' ')),
  );
}

/** Wszystkie kwoty zapisane w tekście, razem z walutą, znakiem i skrótem „tys.” lub „mln”. */
export function findAmounts(text: string): FoundAmount[] {
  const source = normalize(text);
  return [...source.matchAll(NUMBER)].flatMap((match) => {
    const [written] = match;
    let before = source.slice(Math.max(0, match.index - 12), match.index);
    let after = source.slice(match.index + written.length, match.index + written.length + 120);
    if (/^ ?%/.test(after)) return [];

    const isNegative = /(?:^|[ :(])[-−]$/.test(before);
    if (isNegative) before = before.slice(0, -1);
    const scale = SCALES.find(([pattern]) => pattern.test(after));
    if (scale) after = after.replace(scale[0], '').replace(/^[a-ząćęłńóśźż]*\.?/, '');
    const toValue = (part: string) =>
      Number(((isNegative ? -1 : 1) * parseNumber(part) * (scale?.[1] ?? 1)).toFixed(4));

    // W „2 000 EUR 8 600” waluta należy do poprzedniej liczby, nie do 8 600.
    const [, previousDigit, markBefore] = CURRENCY_BEFORE.exec(before) ?? [];
    const markAfter = CURRENCY_AFTER.exec(after)?.[1];
    const own = [previousDigit ? undefined : markBefore, markAfter];
    const mark = own.find((item) => item !== undefined && isKnownMark(item)) ?? null;
    const rare = own.find((item) => item !== undefined && isIsoCode(item)) ?? null;
    const found = mark ?? rare;

    return (found === null ? readings(written) : [written]).map((part) => ({
      value: toValue(part),
      mark: found,
      hasDecimals: /[.,]\d{2}$/.test(part),
    }));
  });
}

const currencyMarks = (currency: string) => CURRENCY_MARKS[currency] ?? [currency.toLowerCase()];

export function containsCurrency(text: string, currency: string): boolean {
  const source = normalize(text);
  return currencyMarks(currency).some((mark) => source.includes(mark));
}

const isBelievable = ({ value, hasDecimals }: FoundAmount) =>
  hasDecimals || Math.abs(value) >= 1000;

/**
 * Kwota w podanej walucie. Waluta przy liczbie musi się zgadzać. Liczba bez waluty (np. w tabeli)
 * wystarcza, gdy ma grosze albo jest duża, bo małe bywają numerami punktów i dniami miesiąca.
 */
export function hasMoney(known: readonly FoundAmount[], value: number, currency: string): boolean {
  const marks = currencyMarks(currency);
  return known.some(
    (found) =>
      found.value === value &&
      (found.mark === null ? isBelievable(found) : marks.includes(found.mark)),
  );
}

/** Czy zdanie modelu zawiera kwotę z walutą, której nie ma w dokumencie. */
export function hasUnsupportedAmount(sentence: string, known: readonly FoundAmount[]): boolean {
  return findAmounts(sentence).some(
    ({ value, mark }) =>
      mark !== null &&
      !known.some(
        (found) =>
          found.value === value &&
          (found.mark === null ? isBelievable(found) : sameMark(found.mark, mark)),
      ),
  );
}

export function containsDate(text: string, isoDate: string): boolean {
  const source = normalize(text);
  const [year = '', month = '', day = ''] = isoDate.split('-');
  const d = Number(day);
  const m = Number(month);
  const full = MONTHS[m - 1] ?? [];
  const names = [...full, ...full.map((name) => `${name.slice(0, 3)}\\.?`)].join('|');
  const roman = ROMAN[m - 1] ?? '';
  // Początek zakresu: „1-31.03.2026” i „od 1 do 31 marca 2026”.
  const range = '(?: ?(?:-|–|do|to) ?\\d{1,2})?';
  const patterns = [
    `(?<!\\d)${year}[-./]${month}[-./]${day}(?!\\d)`,
    `(?<!\\d)0?${d}${range}[-./ ]{1,3}(?:0?${m}|${roman})[-./ ]{1,3}${year}(?!\\d)`,
    `(?<!\\d|\\d[-./])0?${d}[-./]0?${m}[-./]${year.slice(2)}(?![-./]?\\d)`,
    `(?<!\\d)0?${d}(?:\\.|-?go|st|nd|rd|th)?${range}(?: of)? (?:${names}),? ${year}`,
    `(?:${names}) 0?${d}(?:st|nd|rd|th)?,? ${year}`,
  ];
  return patterns.some((pattern) => new RegExp(pattern).test(source));
}

/** To samo słowo w innym przypadku: „Anna” i „Annę”, „Jan” i „Janem”, „Krawiec” i „Krawcem”. */
function sameWord(word: string, part: string): boolean {
  if (word === part) return true;
  if (part.length < 3) return false;
  const stem =
    part.length === 3 ? part.replace(/[aeo]$/, '') : part.slice(0, Math.max(3, part.length - 3));
  return word.startsWith(stem) && Math.abs(word.length - part.length) <= 3;
}

/** Słowa nazwy, z formą prawną sprowadzoną do skrótu. */
const nameWords = (text: string) =>
  normalize(text)
    .replace(/spółk\p{L}+ akcyjn\p{L}+/gu, 's.a.')
    .replace(/spółk\p{L}+ z ograniczoną odpowiedzialnością/gu, 'sp. z o.o.')
    .match(/[\p{L}\d]+/gu) ?? [];

/**
 * Nazwa jest potwierdzona, gdy wszystkie jej słowa stoją blisko siebie. Bez tego z „Anny Nowak”
 * i „Jana Kowalskiego” dałoby się złożyć nieistniejącą „Annę Kowalską”.
 */
export function containsName(text: string, name: string): boolean {
  const words = nameWords(text);
  const parts = nameWords(name);
  if (parts.length === 0) return false;
  return words.some((_, start) => {
    const nearby = words.slice(start, start + parts.length);
    return parts.every((part) => nearby.some((word) => sameWord(word, part)));
  });
}

/** Strona, z której pochodzi wartość: najpierw ta z cytatem, potem pierwsza pasująca. */
export function findSourcePage<T extends Page>(
  pages: readonly T[],
  quote: string,
  matches: (page: T) => boolean,
): number | null {
  const needle = normalize(quote);
  const matching = pages.filter(matches);
  const quoted = matching.find((page) => normalize(page.text).includes(needle));
  return (quoted ?? matching[0])?.page ?? null;
}
