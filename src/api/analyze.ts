import {
  type Analysis,
  AnalysisSchema,
  ApiErrorSchema,
  ApiResultSchema,
} from '../../shared/schema';
import { UserError } from '../lib/errors';
import type { ExtractedPdf } from '../lib/pdf';

export async function requestAnalysis(
  fileName: string,
  { pages, pageCount, warnings }: ExtractedPdf,
  signal: AbortSignal,
): Promise<Analysis> {
  const response = await fetch(new URL('/analyze', import.meta.env.VITE_API_URL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages: pages.filter((page) => page.text !== '') }),
    signal,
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

  const result = ApiResultSchema.safeParse(body);
  if (!result.success) throw new UserError('Usługa analizy zwróciła niepoprawne dane.');
  return AnalysisSchema.parse({
    ...result.data,
    document: { fileName, pages: pageCount, ...result.data.document },
    warnings: [...warnings, ...result.data.warnings],
  } satisfies Analysis);
}
