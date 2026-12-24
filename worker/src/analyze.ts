import {
  type MergeOutput,
  MergeOutputSchema,
  type ModelOutput,
  ModelOutputSchema,
  type Page,
} from '../../shared/schema';
import { askForJson, type RunModel, toContract } from './llm';
import { extractionPrompt, mergePrompt } from './prompts';

const EXTRACTION = toContract(ModelOutputSchema);
const MERGE = toContract(MergeOutputSchema);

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

/** Pyta model o dokument. Kwoty, daty i nazwy z części łączy kod, a opis osobne wywołanie. */
export async function analyze(pages: readonly Page[], run: RunModel): Promise<ModelOutput> {
  const parts = await Promise.all(
    splitIntoChunks(pages).map((chunk) => askForJson(run, extractionPrompt(chunk), EXTRACTION)),
  );
  const [first] = parts;
  if (!first) throw new Error('Brak tekstu do analizy.');
  if (parts.length === 1) return first;

  const description: MergeOutput = await askForJson(run, mergePrompt(parts), MERGE);
  return {
    ...description,
    organizations: parts.flatMap((part) => part.organizations),
    people: parts.flatMap((part) => part.people),
    amounts: parts.flatMap((part) => part.amounts),
    dates: parts.flatMap((part) => part.dates),
  };
}
