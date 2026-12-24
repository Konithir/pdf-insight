import { useCallback, useRef, useState } from 'react';
import type { Analysis } from '../shared/schema';
import { requestAnalysis } from './api/analyze';
import { toUserMessage } from './lib/errors';
import { assertPdf } from './lib/file';
import { extractPdf } from './lib/pdf';

export type AnalysisState =
  | { status: 'idle' }
  | { status: 'working'; fileName: string; stage: string }
  | { status: 'error'; file: File; message: string }
  | { status: 'done'; analysis: Analysis };

/** Prowadzi plik przez kolejne etapy. Nowy plik lub anulowanie unieważnia poprzedni przebieg. */
export function useAnalysis(onDone: (analysis: Analysis) => void) {
  const [state, setState] = useState<AnalysisState>({ status: 'idle' });
  const running = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    running.current?.abort();
    setState({ status: 'idle' });
  }, []);

  const show = useCallback((analysis: Analysis) => {
    running.current?.abort();
    setState({ status: 'done', analysis });
  }, []);

  const start = useCallback(
    async (file: File) => {
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      const { signal } = controller;
      const setStage = (stage: string) => {
        if (!signal.aborted) setState({ status: 'working', fileName: file.name, stage });
      };

      try {
        setStage('Czytam plik');
        await assertPdf(file);
        const pdf = await extractPdf(file, setStage, signal);
        signal.throwIfAborted();
        setStage('Analizuję treść');
        const analysis = await requestAnalysis(file.name, pdf, signal);
        signal.throwIfAborted();
        setState({ status: 'done', analysis });
        onDone(analysis);
      } catch (error) {
        if (!signal.aborted) setState({ status: 'error', file, message: toUserMessage(error) });
      }
    },
    [onDone],
  );

  return { state, start, reset, show };
}
