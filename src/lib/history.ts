import { z } from 'zod';
import { type Analysis, AnalysisSchema } from '../../shared/schema';

const KEY = 'pdf-insight:history:v1';
const MAX_ENTRIES = 5;

const EntrySchema = z.object({
  id: z.string(),
  createdAt: z.iso.datetime(),
  analysis: AnalysisSchema,
});
export type HistoryEntry = z.infer<typeof EntrySchema>;

/** localStorage może być niedostępny lub zawierać stare dane. Wtedy historia jest pusta. */
export function loadHistory(): HistoryEntry[] {
  try {
    const parsed = z
      .array(EntrySchema)
      .safeParse(JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function save(entries: HistoryEntry[]): HistoryEntry[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Brak miejsca lub tryb prywatny: wpis zostaje widoczny do kolejnej analizy.
  }
  return entries;
}

/** Czyta aktualny zapis, żeby druga karta nie przywróciła wyczyszczonej historii. */
export function addToHistory(analysis: Analysis) {
  const entry = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), analysis };
  return save([entry, ...loadHistory()].slice(0, MAX_ENTRIES));
}

export const clearHistory = () => save([]);
