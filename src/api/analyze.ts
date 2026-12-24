import {
  ApiErrorSchema,
  type ModelOutput,
  ModelOutputSchema,
  type Page,
} from '../../shared/schema';
import { UserError } from '../lib/errors';

/** Worker sam kończy po 27 s. Ten limit chroni przed zerwanym połączeniem. */
const REQUEST_TIMEOUT_MS = 35_000;

export async function requestAnalysis(
  pages: readonly Page[],
  signal: AbortSignal,
): Promise<ModelOutput> {
  const response = await fetch(new URL('/analyze', import.meta.env.VITE_API_URL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  }).catch((error: unknown) => {
    if (signal.aborted) throw error;
    throw new UserError('Brak połączenia z usługą analizy. Sprawdź internet i spróbuj ponownie.');
  });

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = ApiErrorSchema.safeParse(body);
    throw new UserError(
      failure.success ? failure.data.error.message : 'Usługa analizy nie odpowiada poprawnie.',
    );
  }

  const result = ModelOutputSchema.safeParse(body);
  if (!result.success) throw new UserError('Usługa analizy zwróciła niepoprawne dane.');
  return result.data;
}
