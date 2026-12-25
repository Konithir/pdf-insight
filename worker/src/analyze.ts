import {
  type Description,
  DescriptionSchema,
  FactsSchema,
  type ModelOutput,
  type Page,
} from '../../shared/schema';
import { askForJson, type RunModel, toContract } from './llm';
import { descriptionPrompt, factsPrompt, mergePrompt } from './prompts';

const FACTS = toContract(FactsSchema);
const DESCRIPTION = toContract(DescriptionSchema);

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

async function describe(chunks: readonly Page[][], run: RunModel): Promise<Description> {
  const parts = await Promise.all(
    chunks.map((chunk) => askForJson(run, descriptionPrompt(chunk), DESCRIPTION)),
  );
  const [first] = parts;
  if (!first) throw new Error('Brak tekstu do analizy.');
  return parts.length === 1 ? first : askForJson(run, mergePrompt(parts), DESCRIPTION);
}

/**
 * Fakty i opis to osobne, równoległe pytania. Przy jednym wspólnym model skracał listę kwot.
 * Fakty z części długiego dokumentu łączy kod, a opisy jeszcze jedno wywołanie.
 */
export async function analyze(pages: readonly Page[], run: RunModel): Promise<ModelOutput> {
  const chunks = splitIntoChunks(pages);
  const [description, facts] = await Promise.all([
    describe(chunks, run),
    Promise.all(chunks.map((chunk) => askForJson(run, factsPrompt(chunk), FACTS))),
  ]);
  return {
    ...description,
    organizations: facts.flatMap((part) => part.organizations),
    people: facts.flatMap((part) => part.people),
    amounts: facts.flatMap((part) => part.amounts),
    dates: facts.flatMap((part) => part.dates),
  };
}
