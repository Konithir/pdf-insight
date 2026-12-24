interface WorkingProps {
  fileName: string;
  stage: string;
  onCancel: () => void;
}

export function Working({ fileName, stage, onCancel }: WorkingProps) {
  return (
    <section className="panel status" aria-live="polite">
      <div className="status__bar" aria-hidden="true" />
      <h2>{stage}</h2>
      <p>{fileName}</p>
      <p className="muted">Zwykle trwa to krócej niż 30 sekund.</p>
      <button type="button" className="button" onClick={onCancel}>
        Anuluj
      </button>
    </section>
  );
}

interface FailureProps {
  message: string;
  onRetry: () => void;
  onReset: () => void;
}

export function Failure({ message, onRetry, onReset }: FailureProps) {
  return (
    <section className="panel status status--error" role="alert">
      <h2>Nie udało się przeanalizować pliku</h2>
      <p>{message}</p>
      <div className="actions">
        <button type="button" className="button button--primary" onClick={onRetry}>
          Spróbuj ponownie
        </button>
        <button type="button" className="button" onClick={onReset}>
          Wróć
        </button>
      </div>
    </section>
  );
}
