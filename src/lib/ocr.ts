import type { PDFPageProxy } from 'pdfjs-dist';

/** OCR jest wolny, więc ma twarde limity. Reszta stron trafia do ostrzeżenia. */
const MAX_PAGES = 3;
const TIME_BUDGET_MS = 12_000;
const RENDER_SCALE = 2;
/** Strona o ogromnych wymiarach nie może zająć całej pamięci przeglądarki. */
const MAX_PIXELS = 12_000_000;
const MIN_CONFIDENCE = 60;

async function renderPage(page: PDFPageProxy): Promise<HTMLCanvasElement> {
  const { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(RENDER_SCALE, Math.sqrt(MAX_PIXELS / (width * height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

/** Zwraca tekst tylko dla stron, które udało się wiarygodnie odczytać. */
export async function recognizePages(
  pages: readonly PDFPageProxy[],
  signal: AbortSignal,
): Promise<Map<number, string>> {
  const recognized = new Map<number, string>();
  // Koniec czasu i anulowanie przez użytkownika zatrzymują OCR w ten sam sposób.
  const stop = AbortSignal.any([signal, AbortSignal.timeout(TIME_BUDGET_MS)]);
  const stopped = new Promise<void>((resolve) => {
    stop.addEventListener('abort', () => resolve(), { once: true });
  });

  const work = async () => {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(['pol', 'eng']);
    const readAll = async () => {
      for (const page of pages.slice(0, MAX_PAGES)) {
        if (stop.aborted) return;
        const { data } = await worker.recognize(await renderPage(page));
        const text = data.text.trim();
        if (!stop.aborted && text !== '' && data.confidence >= MIN_CONFIDENCE) {
          recognized.set(page.pageNumber, text);
        }
      }
    };
    try {
      await Promise.race([readAll(), stopped]);
    } finally {
      await worker.terminate();
    }
  };

  // Nieudany OCR nie przerywa analizy, strona zostaje oznaczona jako nieodczytana.
  await Promise.race([work().catch(() => undefined), stopped]);
  signal.throwIfAborted();
  return new Map(recognized);
}
