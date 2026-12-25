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

/** Małe litery, zwykłe spacje, bez łamania wierszy i dzielenia wyrazów. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\u00ad/g, '')
    .replace(/(\p{Ll})-[^\S\n]*\n\s*(?=\p{Ll})/gu, '$1')
    .replace(/[\s\u00a0\u202f\u2009]+/g, ' ')
    .trim();
}

/** Zapisy walut spotykane w tekście. Pozostałe rozpoznajemy tylko po kodzie ISO, np. „SEK”. */
const CURRENCIES: Readonly<Record<string, string>> = {
  PLN: String.raw`pln|zł(?:ot\p{L}+)?|zl`,
  EUR: 'euro?|€',
  USD: String.raw`usd|us\$|\$`,
  GBP: 'gbp|£',
  CHF: 'chf',
  CZK: 'czk|kč',
};
const ISO_CODES = new Set(Intl.supportedValuesOf('currency'));
export const isCurrencyCode = (code: string) => ISO_CODES.has(code);
const MARK = `(${Object.values(CURRENCIES).join('|')}|[a-z]{3})`;

/** Między liczbą a walutą bywa „,-”, „netto”, koniec zakresu albo kwota słownie w nawiasie. */
const CURRENCY_AFTER = new RegExp(
  String.raw`^(?:,-)?(?: ?(?:netto|brutto|(?:-|–|do|to) ?\d[\d .,]{0,14}|\([^)]{1,80}\)))* ?${MARK}(?!\p{L})`,
  'u',
);
const CURRENCY_BEFORE = new RegExp(String.raw`(\d ?)?(?<!\p{L})${MARK}\)?:? ?$`, 'u');

function toCurrencyCode(mark: string | undefined): string | null {
  if (mark === undefined) return null;
  const known = Object.entries(CURRENCIES).find(([, pattern]) =>
    new RegExp(`^(?:${pattern})$`, 'u').test(mark),
  );
  const code = known?.[0] ?? mark.toUpperCase();
  return ISO_CODES.has(code) ? code : null;
}

const SCALES: readonly (readonly [RegExp, number])[] = [
  [/^ ?(?:tys|thousand|k\b)/, 1_000],
  [/^ ?(?:mln|mio|mill?ion)/, 1_000_000],
  [/^ ?(?:mld|billion)/, 1_000_000_000],
];

/** Liczba z grupami po trzy cyfry albo bez grup, do czterech miejsc po przecinku. */
const NUMBER = /(?<!\d|\d[.,])(?:\d{1,3}(?:[ .,']\d{3}){1,4}|\d+)(?:[.,]\d{1,4})?(?![.,]?\d)/g;

export interface FoundAmount {
  value: number;
  /** Waluta stojąca przy liczbie. */
  currency: string | null;
  /** Liczba bez waluty, która i tak wygląda na kwotę: duża, z groszami albo w komórce tabeli. */
  isPlausible: boolean;
}

/** „1.234,56” to 1234.56, „1,234” to 1234, ale „0,125” to ułamek. */
function parseNumber(written: string): number {
  const decimals = /^0[.,](\d+)$/.exec(written) ?? /[.,](\d{1,2}|\d{4})$/.exec(written);
  const integer = decimals
    ? written.slice(0, written.length - (decimals[1] ?? '').length)
    : written;
  return Number(`${integer.replace(/\D/g, '')}.${decimals?.[1] ?? '0'}`);
}

/** Wszystkie kwoty zapisane w tekście, razem z walutą, znakiem i skrótem „tys.” lub „mln”. */
export function findAmounts(text: string): FoundAmount[] {
  const source = normalize(text);
  return [...source.matchAll(NUMBER)].flatMap((match) => {
    const [written] = match;
    const end = match.index + written.length;
    let before = source.slice(Math.max(0, match.index - 12), match.index);
    let after = source.slice(end, end + 120);
    if (/^ ?%/.test(after)) return [];

    const inCell = before.endsWith('| ') || after.startsWith(' |');
    const isNegative = /(?:^|[ :(])[-−–]$/.test(before);
    if (isNegative) before = before.slice(0, -1);
    const scale = SCALES.find(([pattern]) => pattern.test(after));
    if (scale) after = after.replace(scale[0], '').replace(/^\p{L}*\.?/u, '');
    // Sama liczba w komórce może być ceną, ale „30 maja 2026 |” to data.
    const isAlone = before.endsWith('| ') && /^ (?:\||$)/.test(after);
    const isYear = !isAlone && /^(?:19|20)\d\d$/.test(written);
    const size = Number((parseNumber(written) * (scale?.[1] ?? 1)).toFixed(4));

    // W „2 000 EUR 8 600” waluta należy do poprzedniej liczby, nie do 8 600.
    const [, previousDigit, markBefore] = CURRENCY_BEFORE.exec(before) ?? [];
    return [
      {
        value: isNegative ? -size : size,
        currency:
          (previousDigit ? null : toCurrencyCode(markBefore)) ??
          toCurrencyCode(CURRENCY_AFTER.exec(after)?.[1]),
        isPlausible:
          (size >= 1000 && !isYear) ||
          /[.,]\d{2}$/.test(written) ||
          (inCell && size >= 100 && !isYear),
      },
    ];
  });
}

export function containsCurrency(text: string, currency: string): boolean {
  const pattern = CURRENCIES[currency] ?? currency.toLowerCase();
  return new RegExp(String.raw`(?<!\p{L})(?:${pattern})(?!\p{L})`, 'u').test(normalize(text));
}

/** Waluta przy liczbie musi się zgadzać. Bez waluty wystarcza liczba wyglądająca na kwotę. */
export function hasMoney(known: readonly FoundAmount[], value: number, currency: string): boolean {
  return known.some(
    (found) =>
      found.value === value &&
      (found.currency === null ? found.isPlausible : found.currency === currency),
  );
}

/** Czy zdanie modelu zawiera kwotę z walutą, której nie ma w dokumencie. */
export function hasUnsupportedAmount(sentence: string, known: readonly FoundAmount[]): boolean {
  return findAmounts(sentence).some(
    ({ value, currency }) => currency !== null && !hasMoney(known, value, currency),
  );
}

export function containsDate(text: string, isoDate: string): boolean {
  const source = normalize(text);
  const [year = '', month = '', day = ''] = isoDate.split('-');
  // Dwie cyfry roku nie mówią, które to stulecie, więc przyjmujemy lata 1950-2049.
  const canBeShort = Number(year) >= 1950 && Number(year) < 2050;
  const d = Number(day);
  const m = Number(month);
  const full = MONTHS[m - 1] ?? [];
  const names = [...full, ...full.map((name) => `${name.slice(0, 3)}\\.?`)].join('|');
  const roman = ROMAN[m - 1] ?? '';
  const numericMonth = `[-./ ]{1,3}(?:0?${m}|${roman})[-./ ]{1,3}${year}(?!\\d)`;
  const dash = ' ?(?:-|–|do|to) ?';
  // Początek zakresu: „1-31.03.2026”, „od 1 do 31 marca 2026”, „12.03–15.04.2026”.
  const range = `(?:${dash}\\d{1,2})?`;
  const patterns = [
    `(?<!\\d)${year}[-./]${month}[-./]${day}(?!\\d)`,
    `(?<!\\d)0?${d}${numericMonth}`,
    `(?<!\\d|\\d[-./])0?${d}${dash}\\d{1,2}${numericMonth}`,
    `(?<!\\d|\\d[-./])0?${d}[-./]0?${m}\\.?${dash}\\d{1,2}[-./]\\d{1,2}[-./]${year}(?!\\d)`,
    ...(canBeShort ? [`(?<!\\d|\\d[-./])0?${d}[-./]0?${m}[-./]${year.slice(2)}(?![-./]?\\d)`] : []),
    `(?<!\\d)0?${d}(?:\\.|-?go|st|nd|rd|th)?${range}(?: of)? (?:${names}),? ${year}`,
    `(?:${names}) 0?${d}(?:st|nd|rd|th)?,? ${year}`,
  ];
  return patterns.some((pattern) => new RegExp(pattern).test(source));
}

/** Rdzeń polskiego słowa: bez końcowej samogłoski i ruchomego „e”, np. „Marek” to „mark”. */
const stemOf = (word: string) =>
  word
    .replace(/i?e([^aeiouyąęó])$/, '$1')
    .replace(/[aeiouyąęó]$/, '')
    .replaceAll('ą', 'ę');

/** Końcówki odmiany imion, nazwisk i nazw. Dzięki nim „Janusz” nie potwierdza „Jana”. */
const ENDING =
  /^(?:i?(?:a|ą|e|ę|o|u|y|em|om|ami|ach|ów|owi|owie)|i|iego|iemu|ego|emu|ej|iej|im|ym|imi|ymi|ich|ych)?$/;

/** To samo słowo w innym przypadku: „Anna” i „Annę”, „Jan” i „Janem”, „Krawiec” i „Krawcem”. */
function sameWord(word: string, part: string): boolean {
  if (word === part) return true;
  if (part.length < 3) return false;
  const folded = word.replaceAll('ą', 'ę');
  return [stemOf(part), part.replaceAll('ą', 'ę')].some(
    (stem) => folded.startsWith(stem) && ENDING.test(folded.slice(stem.length)),
  );
}

/** Słowa nazwy, z formą prawną w jednym zapisie: „Spółka Akcyjna”, „S.A.” i „SA” to to samo. */
const nameWords = (text: string) =>
  normalize(text)
    .replace(
      /(?:sp\.?|spółk\p{L}+) z ?(?:o\.? ?o(?!\p{L})|ograniczoną odpowiedzialnością)/gu,
      'spzoo',
    )
    .replace(/(?<!\p{L})(?:s\.? ?a(?!\p{L})|spółk\p{L}+ akcyjn\p{L}+)/gu, 'spa')
    .replace(/(?<!\p{L})(?:sp\.? ?j(?!\p{L})|spółk\p{L}+ jawn\p{L}+)/gu, 'spj')
    .replace(/(?<!\p{L})(?:sp\.? ?k(?!\p{L})|spółk\p{L}+ komandytow\p{L}+)/gu, 'spk')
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
    // Każde słowo tekstu może potwierdzić tylko jeden człon nazwy.
    const nearby = words.slice(start, start + parts.length);
    return parts.every((part) => {
      const index = nearby.findIndex((word) => sameWord(word, part));
      if (index !== -1) nearby.splice(index, 1);
      return index !== -1;
    });
  });
}

/** Strona, z której pochodzi wartość: najpierw ta z cytatem, potem pierwsza pasująca. */
export function findSourcePage<T extends Page>(
  pages: readonly T[],
  quote: string,
  matches: (page: T) => boolean,
): number | null {
  const plain = (text: string) => normalize(text.replaceAll('|', ' '));
  const needle = plain(quote);
  const matching = pages.filter(matches);
  const quoted = matching.find((page) => plain(page.text).includes(needle));
  return (quoted ?? matching[0])?.page ?? null;
}
