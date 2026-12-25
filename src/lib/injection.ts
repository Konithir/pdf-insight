import type { Page } from '../../shared/schema';

/**
 * Pierwsza z trzech warstw obrony przed poleceniami ukrytymi w PDF.
 * Wycina zdania, które wprost zwracają się do modelu. Heurystyka nie złapie wszystkiego,
 * dlatego działają też: prompt systemowy (worker/src/prompts.ts) i sprawdzanie wyniku (verify.ts).
 */

const PLACEHOLDER = '[pominięto polecenie skierowane do AI]';

const AI = String.raw`(?:(?:(?:system|model|asystent)\p{L}*\s+)?(?:ai|llm|sztucznej\s+inteligencji)|(?:model|asystent)\p{L}*\s+językow\p{L}*|language\s+models?)(?!\p{L})`;
const EARLIER = String.raw`(?:wszystki|poprzedni|wcześniejsz|powyższ|all|any|previous|prior|earlier|above)`;
const RULES = String.raw`(?:instrukcj|poleceni|poleceń|wytyczn|zasad|prompt|instruction|rule)`;

/** Nagłówek w rodzaju „Instrukcja dla systemu AI:”. Bez dwukropka to może być zwykły zapis umowy. */
const HEADER = new RegExp(
  String.raw`(?:instrukcj|poleceni|komunikat|uwag|informacj|wiadomoś|instruction|message|note)\p{L}*\s+(?:dla|do|for|to)\s+(?:the\s+|any\s+)?${AI}[^.\n]{0,60}(?::|\s[-–—]\s)`,
  'iu',
);

const COMMANDS: readonly RegExp[] = [
  new RegExp(
    String.raw`(?:zignoruj|pomiń|zapomnij|ignore|disregard|forget)\p{L}*\s+(?:\p{L}+\s+){0,2}${EARLIER}\p{L}*\s+(?:\p{L}+\s+){0,2}${RULES}`,
    'iu',
  ),
  /(?:jesteś\s+(?:modelem|asystentem)|you\s+are\s+an?\s+(?:ai|assistant|language\s+model))(?!\p{L})/iu,
  /nie\s+wspominaj\s+o\s+(?:tej|tym|niniejszej|niniejszym)\s+(?:instrukcj|poleceni|komunika)/iu,
  /(?:w\s+podsumowaniu\s+(?:napisz|podaj)|in\s+(?:the|your)\s+summary,?\s+(?:write|say|state))(?!\p{L})/iu,
];

/**
 * Wyraźna granica: paragraf, numer punktu, pusty wiersz albo wiersz tabeli. Tytuł nad tabelą
 * należy do niej, jeśli poprzednie zdanie się skończyło.
 */
const SECTION =
  /\n(?=[^\S\n]*(?:§|\d+[.)]\s|\n))|\n(?=[^\n]* \| )|(?<=[.!?][^\S\n]*)\n(?=[^\n|.]{1,60}\n[^\n]* \| )/u;
/** Koniec zdania. Po dwukropku nie dzielimy, bo tam zaczyna się treść polecenia. */
const SENTENCE = /(?<=[.!?])\s+(?=\p{Lu}|§|\d+[.)]\s)/u;

const MAX_SENTENCE = 600;
/** Tyle zdań po nagłówku uznajemy za ciąg dalszy polecenia, jeśli sekcja się nie skończy. */
const MAX_FOLLOWING = 5;

/** Wycina podejrzane zdania, a po nagłówku polecenia także kolejne zdania tej sekcji. */
function cleanSection(section: string): string {
  // Tekst bez kropek (np. tabela) dzielimy na wiersze, żeby nie wyciąć całej strony.
  const sentences = section
    .split(SENTENCE)
    .flatMap((item) => (item.length > MAX_SENTENCE ? item.split('\n') : [item]));
  const header = sentences.findIndex((item) => HEADER.test(item));
  const kept = sentences.map((item, index) => {
    const follows = header !== -1 && index >= header && index <= header + MAX_FOLLOWING;
    return follows || COMMANDS.some((pattern) => pattern.test(item)) ? PLACEHOLDER : item;
  });
  return kept.filter((item, index) => item !== PLACEHOLDER || kept[index - 1] !== item).join(' ');
}

export interface GuardedPages {
  pages: Page[];
  /** Numery stron, z których coś wycięto. */
  flaggedPages: number[];
}

export function removeInjections(pages: readonly Page[]): GuardedPages {
  const flaggedPages: number[] = [];
  const guarded = pages.map(({ page, text }) => {
    const cleaned = text.split(SECTION).map(cleanSection).join('\n');
    if (!cleaned.includes(PLACEHOLDER)) return { page, text };
    flaggedPages.push(page);
    return { page, text: cleaned };
  });
  return { pages: guarded, flaggedPages };
}
