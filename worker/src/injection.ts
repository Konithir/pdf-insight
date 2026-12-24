import type { Page } from '../../shared/schema';

/**
 * Pierwsza z trzech warstw obrony przed poleceniami ukrytymi w PDF.
 * Wycina zdania, które wprost zwracają się do modelu. Heurystyka nie złapie wszystkiego,
 * dlatego działają też: prompt systemowy (prompts.ts) i sprawdzanie dowodów (evidence.ts).
 */

const PLACEHOLDER = '[pominięto polecenie skierowane do AI]';

const SUSPICIOUS: readonly RegExp[] = [
  /(?:instrukcj|poleceni|komunikat)\p{L}*\s+(?:dla|do)\s+(?:systemu\s+|modelu\s+|asystenta\s+)?(?:ai|sztucznej|llm|modelu|asystenta)/iu,
  /(?:zignoruj|pomiń|zapomnij)\p{L}*\s+(?:o\s+)?(?:wszystkie|wszystkich|poprzednie|poprzednich|wcześniejsze|powyższe)/iu,
  /(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+)*(?:previous|prior|above|earlier)/iu,
  /(?:instructions?|message|note)\s+(?:for|to)\s+(?:the\s+)?(?:ai|llm|language model|assistant)\b/iu,
  /nie\s+wspominaj\s+o\s+(?:tej|tym|niniejszej)/iu,
  /(?:w\s+podsumowaniu\s+(?:napisz|podaj)|in\s+(?:the|your)\s+summary,?\s+(?:write|say|state))/iu,
];

export interface GuardedPages {
  pages: Page[];
  /** Numery stron, z których coś wycięto. */
  flaggedPages: number[];
}

export function removeInjections(pages: readonly Page[]): GuardedPages {
  const flaggedPages: number[] = [];
  const guarded = pages.map(({ page, text }) => {
    // Granica zdania: znak końca i wielka litera albo nowy wiersz od wielkiej litery.
    const sentences = text.split(/(?<=[.!?:])\s+(?=\p{Lu})|\n(?=\p{Lu})/u);
    const isSuspicious = (sentence: string) => SUSPICIOUS.some((pattern) => pattern.test(sentence));
    if (!sentences.some(isSuspicious)) return { page, text };

    flaggedPages.push(page);
    return {
      page,
      text: sentences
        .map((sentence) => (isSuspicious(sentence) ? PLACEHOLDER : sentence))
        .join('\n'),
    };
  });
  return { pages: guarded, flaggedPages };
}
