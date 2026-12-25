import { z } from 'zod';
import type { Prompt } from './prompts';

/** Minimalny kontrakt, dzięki któremu testy podstawiają własny model. */
export type RunModel = (prompt: Prompt, jsonSchema: Record<string, unknown>) => Promise<unknown>;

export class ModelOutputError extends Error {}

const ResponseSchema = z.union([
  z.object({ response: z.union([z.string(), z.record(z.string(), z.unknown())]) }),
  z.object({
    choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
  }),
]);

/** Schemat Zod i jego wersja dla modelu, liczona raz przy starcie, a nie przy każdym żądaniu. */
export interface Contract<T> {
  schema: z.ZodType<T>;
  jsonSchema: Record<string, unknown>;
}
export const toContract = <T>(schema: z.ZodType<T>): Contract<T> => ({
  schema,
  jsonSchema: z.toJSONSchema(schema, {
    // Workers AI odrzuca pole, które ma naraz `format` i `pattern`. Wzorzec jest dokładniejszy.
    override: ({ jsonSchema }) => {
      if (jsonSchema.pattern !== undefined) delete jsonSchema.format;
    },
  }),
});

/** Modele zwracają JSON jako obiekt, tekst albo tekst w bloku ```json. */
export function parseModelResponse(raw: unknown): unknown {
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new ModelOutputError('Nieznany kształt odpowiedzi modelu.');
  const content =
    'response' in parsed.data ? parsed.data.response : parsed.data.choices[0]?.message.content;
  if (typeof content !== 'string') return content;

  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start === -1 || end <= start) throw new ModelOutputError('Odpowiedź bez obiektu JSON.');
  try {
    return JSON.parse(content.slice(start, end + 1));
  } catch {
    throw new ModelOutputError('Odpowiedź nie jest poprawnym JSON-em.');
  }
}

/** Najwyżej dwie próby. Druga dostaje listę błędów pierwszej. Potem wyjątek. */
export async function askForJson<T>(
  run: RunModel,
  prompt: Prompt,
  { schema, jsonSchema }: Contract<T>,
): Promise<T> {
  let problem = '';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const user = problem
      ? `${prompt.user}\n\nPoprzednia odpowiedź była błędna: ${problem}. Zwróć poprawiony JSON.`
      : prompt.user;
    try {
      const result = schema.safeParse(
        parseModelResponse(await run({ system: prompt.system, user }, jsonSchema)),
      );
      if (result.success) return result.data;
      problem = result.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
    } catch (error) {
      if (!(error instanceof ModelOutputError)) throw error;
      problem = error.message;
    }
  }
  throw new ModelOutputError(problem);
}
