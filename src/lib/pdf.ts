import type { PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { LIMITS, type Page } from '../../shared/schema';
import { UserError } from './errors';
import { recognizePages } from './ocr';

export interface ExtractedPdf {
  pageCount: number;
  pages: Page[];
  warnings: string[];
}

/** Strona z mniejszą liczbą znaków jest traktowana jak skan. */
const MIN_TEXT_CHARS = 20;
/** Skan może mieć stopkę z tekstem, dlatego krótkie strony sprawdzamy też pod kątem obrazów. */
const SPARSE_TEXT_CHARS = 150;

async function readPageText(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent();
  return items
    .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
    .join('')
    .trim();
}

function describeOpenError(error: unknown): UserError {
  const name = error instanceof Error ? error.name : '';
  return new UserError(
    name === 'PasswordException'
      ? 'Ten PDF jest zabezpieczony hasłem. Wgraj wersję bez hasła.'
      : 'Nie udało się otworzyć pliku. PDF może być uszkodzony.',
  );
}

const tooMuchText = () =>
  new UserError('Dokument ma za dużo tekstu. Podziel go na mniejsze pliki.');

export async function extractPdf(
  file: File,
  onStage: (stage: string) => void,
  signal: AbortSignal,
) {
  // pdf.js waży ponad 1 MB, więc pobieramy go dopiero po wybraniu pliku.
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise.catch((error: unknown) => {
      throw describeOpenError(error);
    });
    if (pdf.numPages > LIMITS.pages) {
      throw new UserError(`Dokument ma ${pdf.numPages} stron. Limit to ${LIMITS.pages}.`);
    }

    const pages: Page[] = [];
    const scans: PDFPageProxy[] = [];
    let total = 0;
    for (let number = 1; number <= pdf.numPages; number += 1) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const text = await readPageText(page);
      pages.push({ page: number, text });
      total += text.length;
      if (total > LIMITS.totalChars) throw tooMuchText();
      const isScan =
        text.length < MIN_TEXT_CHARS ||
        (text.length < SPARSE_TEXT_CHARS &&
          (await page.getOperatorList()).fnArray.includes(pdfjs.OPS.paintImageXObject));
      if (isScan) scans.push(page);
    }

    const warnings: string[] = [];
    if (scans.length > 0) {
      onStage('Odczytuję skany');
      const recognized = await recognizePages(scans, signal);
      for (const page of pages) page.text = recognized.get(page.page) ?? page.text;

      const read = [...recognized.keys()];
      const unread = scans.map((page) => page.pageNumber).filter((n) => !recognized.has(n));
      if (read.length > 0) {
        warnings.push(`Skan odczytany automatycznie (strona ${read.join(', ')}). Sprawdź dane.`);
      }
      if (unread.length > 0) {
        warnings.push(
          `Nie udało się odczytać tekstu (strona ${unread.join(', ')}). Analiza może pomijać ważne informacje, w tym zmiany warunków.`,
        );
      }
    }

    total = pages.reduce((sum, page) => sum + page.text.length, 0);
    if (total < MIN_TEXT_CHARS) {
      throw new UserError('W tym pliku nie ma tekstu, który da się odczytać.');
    }
    if (total > LIMITS.totalChars) throw tooMuchText();
    return { pageCount: pdf.numPages, pages, warnings } satisfies ExtractedPdf;
  } finally {
    await task.destroy();
  }
}
