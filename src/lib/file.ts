import { LIMITS } from '../../shared/schema';
import { UserError } from './errors';

/** Rozszerzenie można zmienić, dlatego sprawdzamy też sygnaturę pliku. */
export async function assertPdf(file: File): Promise<void> {
  if (file.size === 0) throw new UserError('Ten plik jest pusty.');
  if (file.size > LIMITS.fileBytes) {
    throw new UserError('Plik jest za duży. Limit to 10 MB.');
  }
  const head = await file.slice(0, 1024).text();
  if (!head.includes('%PDF-')) throw new UserError('To nie jest plik PDF.');
}

export function downloadJson(data: unknown, pdfName: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${pdfName.replace(/\.pdf$/i, '')}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
