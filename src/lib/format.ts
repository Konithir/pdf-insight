import type { Analysis } from '../../shared/schema';

const LOCALE = 'pl-PL';

export function formatAmount(value: number, currency: string): string {
  // „code” zamiast symbolu: trzyliterowy skrót nigdy nie jest niejednoznaczny.
  return new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    // Stawki za kWh lub minutę mają więcej miejsc niż grosze.
    maximumFractionDigits: 4,
  }).format(value);
}

export function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );
}

export function formatLanguage(code: string): string {
  return new Intl.DisplayNames([LOCALE], { type: 'language' }).of(code) ?? code;
}

export function formatPages(count: number): string {
  const lastDigit = count % 10;
  const lastTwo = count % 100;
  if (count === 1) return '1 strona';
  const few = lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14);
  return `${count} ${few ? 'strony' : 'stron'}`;
}

export const TYPE_LABELS: Readonly<Record<Analysis['document']['type'], string>> = {
  faktura: 'Faktura',
  umowa: 'Umowa',
  oferta: 'Oferta',
  raport: 'Raport',
  inne: 'Dokument',
};
