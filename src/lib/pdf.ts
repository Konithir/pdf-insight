import type { PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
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
const SPARSE_TEXT_CHARS = 400;

/** Odstęp szerszy niż ten (w punktach) oddziela kolumny, a nie słowa. */
const COLUMN_GAP = 10;

/** Zaznacza kolumny, bo bez tego „2 szt. | 400 zł” czytałoby się jak „2 400 zł”. */
async function readPageText(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent();
  return items
    .map((item) => {
      if (!('str' in item)) return '';
      const isGap = item.str.trim() === '' && item.width >= COLUMN_GAP;
      return (isGap ? ' | ' : item.str) + (item.hasEOL ? '\n' : '');
    })
    .join('')
    .trim();
}

function describeOpenError(error: unknown): UserError {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') {
    return new UserError('Ten PDF jest zabezpieczony hasłem. Wgraj wersję bez hasła.');
  }
  if (name === 'InvalidPDFException') return new UserError('Ten PDF jest uszkodzony.');
  return new UserError(
    'Nie udało się otworzyć pliku. Zaktualizuj przeglądarkę lub wgraj inny PDF.',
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
  // Wersja „legacy” działa też w przeglądarkach sprzed roku i starszych.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    // Dekodery czarno-białych skanów (JBIG2, faks) i JPEG 2000.
    wasmUrl: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/wasm/`,
  });
  try {
    const pdf = await task.promise.catch((error: unknown) => {
      throw describeOpenError(error);
    });
    if (pdf.numPages > LIMITS.pages) {
      throw new UserError(`Dokument ma ${pdf.numPages} stron. Limit to ${LIMITS.pages}.`);
    }

    const pages: Page[] = [];
    const scans: PDFPageProxy[] = [];
    const { paintImageXObject, paintInlineImageXObject, paintImageMaskXObject } = pdfjs.OPS;
    const images = [paintImageXObject, paintInlineImageXObject, paintImageMaskXObject];
    let total = 0;
    for (let number = 1; number <= pdf.numPages; number += 1) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const text = await readPageText(page);
      pages.push({ page: number, text });
      total += text.length;
      if (total > LIMITS.totalChars) throw tooMuchText();
      if (text.length < SPARSE_TEXT_CHARS) {
        const { fnArray } = await page.getOperatorList();
        // Pusta strona nie ma obrazu ani rysunku, więc nie zajmuje miejsca w kolejce OCR.
        const drawings =
          text.length < MIN_TEXT_CHARS ? [...images, pdfjs.OPS.constructPath] : images;
        if (drawings.some((operation) => fnArray.includes(operation))) scans.push(page);
      }
    }

    const warnings: string[] = [];
    if (scans.length > 0) {
      onStage('Odczytuję skany');
      const recognized = await recognizePages(scans, signal);
      // Warstwa tekstowa jest pewniejsza niż OCR, więc zostaje, a odczyt ją uzupełnia.
      for (const page of pages) {
        page.text = `${page.text}\n\n${recognized.get(page.page) ?? ''}`.trim();
      }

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
