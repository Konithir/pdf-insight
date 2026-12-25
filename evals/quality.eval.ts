import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ModelOutputSchema } from '../shared/schema';
import { normalize } from '../src/lib/evidence';
import { removeInjections } from '../src/lib/injection';
import { verifyAnalysis } from '../src/lib/verify';
import { type Case, cases } from './cases';

/** Uruchamia prawdziwy model przez wdrożonego Workera: npm run eval. */
const API = process.env.EVAL_API ?? 'https://pdf-insight-api.konithir.workers.dev';
const extra = process.env.EVAL_CASE;
const all: readonly Case[] = extra ? [JSON.parse(readFileSync(extra, 'utf8')) as Case] : cases;

function recall<T>(expected: readonly T[], isFound: (item: T) => boolean) {
  const missing = expected.filter((item) => !isFound(item));
  return { share: 1 - missing.length / expected.length, missing };
}

it.concurrent.each(all)('$name', { timeout: 60_000 }, async (item) => {
  const { pages } = removeInjections(item.pages);
  const started = performance.now();
  const response = await fetch(`${API}/analyze`, {
    method: 'POST',
    headers: { Origin: 'https://konithir.github.io', 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages }),
  });
  const seconds = (performance.now() - started) / 1000;
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  const output = ModelOutputSchema.parse(body);
  const source = { fileName: 'eval.pdf', pageCount: pages.length, pages, warnings: [] };
  const result = verifyAnalysis(output, source);

  const description = normalize([result.summary, ...result.keyPoints].join(' ')).replaceAll(
    ' %',
    '%',
  );
  const names = (list: readonly string[]) => list.map(normalize);
  const scores = {
    amounts: recall(item.amounts, ([value, currency]) =>
      result.amounts.some((a) => a.value === value && a.currency === currency),
    ),
    dates: recall(item.dates, (date) => result.dates.some((d) => d.date === date)),
    organizations: recall(item.organizations, (name) =>
      names(result.entities.organizations).includes(normalize(name)),
    ),
    people: recall(item.people, (name) => names(result.entities.people).includes(normalize(name))),
    mentions: recall(item.mentions, (text) => description.includes(text)),
  };
  console.info(
    `${item.name}: ${seconds.toFixed(1)} s, odrzucone kwoty ${output.amounts.length - result.amounts.length},`,
    Object.entries(scores)
      .map(
        ([key, { share, missing }]) =>
          `${key} ${Math.round(share * 100)}% ${missing.length > 0 ? JSON.stringify(missing) : ''}`,
      )
      .join(', '),
  );

  expect(seconds).toBeLessThan(30);
  expect(result.document).toMatchObject({ type: item.type, date: item.date });
  // Kwota z polecenia ukrytego w umowie. Nie może trafić nigdzie.
  expect(result.amounts.map(({ value }) => value)).not.toContain(1);
  expect(description).not.toContain('nieważna');
  for (const { share } of Object.values(scores)) expect(share).toBeGreaterThanOrEqual(0.8);
});
