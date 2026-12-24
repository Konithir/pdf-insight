import type { Analysis } from '../../shared/schema';
import type { HistoryEntry } from '../lib/history';

interface Props {
  entries: readonly HistoryEntry[];
  onOpen: (analysis: Analysis) => void;
  onClear: () => void;
}

const formatTime = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'short', timeStyle: 'short' });

export function History({ entries, onOpen, onClear }: Props) {
  if (entries.length === 0) return null;
  return (
    <section className="history">
      <h2>Ostatnie analizy</h2>
      <ul>
        {entries.map(({ id, createdAt, analysis }) => (
          <li key={id}>
            <button type="button" onClick={() => onOpen(analysis)}>
              <span>{analysis.document.title ?? analysis.document.fileName}</span>
              <time dateTime={createdAt}>{formatTime.format(new Date(createdAt))}</time>
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">Zapisane tylko w tej przeglądarce.</p>
      <button type="button" className="button" onClick={onClear}>
        Wyczyść historię
      </button>
    </section>
  );
}
