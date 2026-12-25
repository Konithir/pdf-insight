import { type ReactNode, useEffect, useRef } from 'react';
import type { Analysis } from '../../shared/schema';
import { downloadJson } from '../lib/file';
import { formatAmount, formatDate, formatLanguage, formatPages, TYPE_LABELS } from '../lib/format';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="result-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const Empty = () => <p className="muted">Brak w dokumencie</p>;

function TagList({ items }: { items: readonly string[] }) {
  if (items.length === 0) return <Empty />;
  return (
    <ul className="tags">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

interface FactRow {
  value: string;
  context: string;
  sourcePage: number;
}

function FactTable({ label, rows }: { label: string; rows: readonly FactRow[] }) {
  if (rows.length === 0) return <Empty />;
  return (
    <table className="facts">
      <thead className="visually-hidden">
        <tr>
          <th scope="col">{label}</th>
          <th scope="col">Czego dotyczy</th>
          <th scope="col">Strona</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.value}|${row.context}`}>
            <th scope="row">{row.value}</th>
            <td>{row.context}</td>
            <td className="facts__page">s. {row.sourcePage}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Results({ analysis }: { analysis: Analysis }) {
  const { document, entities, amounts, dates, warnings } = analysis;
  const heading = useRef<HTMLHeadingElement>(null);
  // Czytnik ekranu i klawiatura przechodzą od razu do gotowego wyniku.
  useEffect(() => heading.current?.focus(), [analysis]);

  return (
    <article className="panel results">
      <header className="results__header">
        <div>
          <p className="muted">
            {TYPE_LABELS[document.type]}, {formatPages(document.pages)},{' '}
            {formatLanguage(document.language)}
            {document.date !== null && `, ${formatDate(document.date)}`}
          </p>
          <h2 ref={heading} tabIndex={-1}>
            {document.title ?? document.fileName}
          </h2>
        </div>
        <button
          type="button"
          className="button button--primary"
          onClick={() => downloadJson(analysis, document.fileName)}
        >
          Pobierz JSON
        </button>
      </header>

      {warnings.length > 0 && (
        <ul className="warnings" aria-label="Ostrzeżenia">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <p className="summary">{analysis.summary}</p>

      <Section title="Najważniejsze ustalenia">
        <ul className="points">
          {analysis.keyPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </Section>

      <Section title="Kwoty">
        <FactTable
          label="Kwota"
          rows={amounts.map((item) => ({
            ...item,
            value: formatAmount(item.value, item.currency),
          }))}
        />
      </Section>
      <Section title="Daty">
        <FactTable
          label="Data"
          rows={dates.map((item) => ({ ...item, value: formatDate(item.date) }))}
        />
      </Section>

      <div className="results__pair">
        <Section title="Organizacje">
          <TagList items={entities.organizations} />
        </Section>
        <Section title="Osoby">
          <TagList items={entities.people} />
        </Section>
      </div>
      <Section title="Słowa kluczowe">
        <TagList items={analysis.keywords} />
      </Section>

      <details className="json">
        <summary>Podgląd JSON</summary>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- przewijany blok musi być osiągalny z klawiatury */}
        <pre tabIndex={0}>{JSON.stringify(analysis, null, 2)}</pre>
      </details>
    </article>
  );
}
