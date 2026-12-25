import { useCallback, useEffect, useState } from 'react';
import type { Analysis } from '../shared/schema';
import { History } from './components/History';
import { Results } from './components/Results';
import { Failure, Working } from './components/Status';
import { UploadZone } from './components/UploadZone';
import { addToHistory, clearHistory, loadHistory } from './lib/history';
import { useAnalysis } from './useAnalysis';

export function App() {
  const [history, setHistory] = useState(loadHistory);
  const remember = useCallback((analysis: Analysis) => setHistory(addToHistory(analysis)), []);
  const { state, start, reset, show } = useAnalysis(remember);

  // Plik upuszczony poza polem otworzyłby się zamiast aplikacji.
  useEffect(() => {
    const stopOpening = (event: DragEvent) => event.preventDefault();
    window.addEventListener('dragover', stopOpening);
    window.addEventListener('drop', stopOpening);
    return () => {
      window.removeEventListener('dragover', stopOpening);
      window.removeEventListener('drop', stopOpening);
    };
  }, []);

  return (
    <div className="page">
      <header className="masthead">
        <h1>PDF Insight</h1>
        <p>Podsumowanie i uporządkowane dane z dokumentu PDF.</p>
      </header>

      <main>
        {state.status === 'working' && (
          <Working fileName={state.fileName} stage={state.stage} onCancel={reset} />
        )}
        {state.status === 'error' && (
          <Failure message={state.message} onRetry={() => void start(state.file)} onReset={reset} />
        )}
        {state.status === 'done' && <Results analysis={state.analysis} />}

        {(state.status === 'idle' || state.status === 'done') && (
          <>
            <UploadZone compact={state.status === 'done'} onFile={(file) => void start(file)} />
            <p className="privacy">
              Plik zostaje w przeglądarce. Odczytany z niego tekst trafia do modelu AI w usłudze
              Cloudflare Workers AI. Nie wgrywaj dokumentów, których nie możesz tak przetworzyć.
            </p>
            <History entries={history} onOpen={show} onClear={() => setHistory(clearHistory())} />
          </>
        )}
      </main>
    </div>
  );
}
