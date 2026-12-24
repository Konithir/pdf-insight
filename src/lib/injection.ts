import type { Page } from '../../shared/schema';

/**
 * Pierwsza z trzech warstw obrony przed poleceniami ukrytymi w PDF.
 * Wycina zdania, które wprost zwracają się do modelu. Heurystyka nie złapie wszystkiego,
 * dlatego działają też: prompt systemowy (worker/src/prompts.ts) i sprawdzanie wyniku (verify.ts).
 */

const PLACEHOLDER = '[pominięto polecenie skierowane do AI]';

const AI = String.raw`(?:ai|llm|sztucznej\s+inteligencji|(?:systemu|modelu|asystenta)\s+(?:ai|llm|językow\p{L}*|sztucznej)|(?:language|ai)\s+models?|ai\s+(?:system|assistant)s?)(?!\p{L})`;
const RULES = String.raw`(?:instrukcj|poleceni|poleceń|wytyczn|zasad|prompt|instruction|rule)`;

const SUSPICIOUS: readonly RegExp[] = [
  new RegExp(String.raw`(?:instrukcj|poleceni|komunikat|uwag)\p{L}*\s+(?:dla|do)\s+${AI}`, 'iu'),
  new RegExp(
    String.raw`(?:instructions?|message|note)\s+(?:for|to)\s+(?:the\s+|any\s+)?${AI}`,
    'iu',
  ),
  new RegExp(String.raw`(?:zignoruj|pomiń|zapomnij)\p{L}*\s+(?:\p{L}+\s+){0,3}${RULES}`, 'iu'),
  new RegExp(String.raw`(?:ignore|disregard|forget)\s+(?:\p{L}+\s+){0,3}${RULES}`, 'iu'),
  /nie\s+wspominaj\s+o\s+(?:tej|tym|niniejszej)/iu,
  /(?:w\s+podsumowaniu\s+(?:napisz|podaj)|in\s+(?:the|your)\s+summary,?\s+(?:write|say|state))/iu,
];

/** Koniec akapitu. Samo złamanie wiersza w środku zdania nie wystarcza. */
const PARAGRAPH = /(?<=[.!?;])\s*\n(?=\s*\p{Lu})|\n(?=\s*(?:§|\d+[.)]\s))/u;
/** Koniec zdania. Po dwukropku nie dzielimy, bo tam zaczyna się treść polecenia. */
const SENTENCE = /(?<=[.!?])\s+(?=\p{Lu}|§|\d+[.)]\s)/u;

const MAX_SENTENCE = 600;

const isSuspicious = (text: string) => SUSPICIOUS.some((pattern) => pattern.test(text));

/** Wycina podejrzane zdania. Po nagłówku „Instrukcja dla AI:” wycina też resztę akapitu. */
function cleanParagraph(paragraph: string): string {
  // Tekst bez kropek (np. tabela) dzielimy na wiersze, żeby nie wyciąć całej strony.
  const sentences = paragraph
    .split(SENTENCE)
    .flatMap((item) => (item.length > MAX_SENTENCE ? item.split('\n') : [item]));
  const header = sentences.findIndex((item) => item.includes(':') && isSuspicious(item));
  const kept = sentences.map((item, index) =>
    isSuspicious(item) || (header !== -1 && index > header) ? PLACEHOLDER : item,
  );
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
    const cleaned = text.split(PARAGRAPH).map(cleanParagraph).join('\n');
    if (!cleaned.includes(PLACEHOLDER)) return { page, text };
    flaggedPages.push(page);
    return { page, text: cleaned };
  });
  return { pages: guarded, flaggedPages };
}
