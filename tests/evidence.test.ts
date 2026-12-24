import { describe, expect, it } from 'vitest';
import {
  containsAmount,
  containsCurrency,
  containsDate,
  containsMoney,
  containsName,
} from '../worker/src/evidence';

describe('containsAmount', () => {
  it.each([
    ['wynosi 184 500,00 zł', 184500],
    ['wynosi 184\u00a0500 zł', 184500],
    ['łącznie (295\n200,00 zł)', 295200],
    ['EUR 1,234.50 total', 1234.5],
    ['Do zapłaty: 68 080,50 zł', 68080.5],
    ['stawka 1,15 zł/km', 1.15],
    ['wzrost o 4,2 mln zł', 4_200_000],
    ['1 55 350,00 23% 12 730,50', 55350],
  ])('znajduje kwotę w „%s”', (text, value) => {
    expect(containsAmount(text, value)).toBe(true);
  });

  it.each([
    ['wynosi 184 500,00 zł', 184501],
    ['numer 1184500', 184500],
    ['wynosi 184 500,50 zł', 184500],
    ['wynosi 184 500,00 zł', 1],
    ['wzrost o 4,2 mln zł', 4.2],
  ])('nie potwierdza kwoty spoza „%s”: %d', (text, value) => {
    expect(containsAmount(text, value)).toBe(false);
  });
});

describe('containsMoney', () => {
  it('wymaga waluty obok małej liczby', () => {
    expect(containsMoney('1. Ryczałt wynosi 184 500 zł', 1, 'PLN')).toBe(false);
    expect(containsMoney('stawka 240 zł netto', 240, 'PLN')).toBe(true);
    expect(containsMoney('hosting $890 miesięcznie', 890, 'USD')).toBe(true);
    expect(containsMoney('hosting 890 USD', 890, 'EUR')).toBe(false);
  });

  it('odrzuca dużą kwotę w innej walucie niż w dokumencie', () => {
    const text = 'licencja 10 000 EUR, serwis 500 PLN';
    expect(containsMoney(text, 10_000, 'EUR')).toBe(true);
    expect(containsMoney(text, 10_000, 'PLN')).toBe(false);
  });

  it('przyjmuje dużą kwotę z tabeli bez waluty i zapis skrócony', () => {
    expect(containsMoney('1 55 350,00 23% 12 730,50', 55350, 'PLN')).toBe(true);
    expect(containsMoney('wzrost o 4,2 mln zł', 4_200_000, 'PLN')).toBe(true);
    expect(containsMoney('wzrost o 4,2 mln zł', 4_200_000, 'EUR')).toBe(false);
  });
});

describe('containsDate', () => {
  it.each(['12.03.2026 r.', '2026-03-12', '12 marca\n2026 r.', 'March 12, 2026', '12. März 2026'])(
    'rozpoznaje zapis „%s”',
    (text) => expect(containsDate(text, '2026-03-12')).toBe(true),
  );

  it('nie myli dnia 12 z dniem 2', () => {
    expect(containsDate('12.03.2026', '2026-03-02')).toBe(false);
  });
});

describe('containsName i containsCurrency', () => {
  it('dopasowuje odmienione nazwisko, ale nie obce', () => {
    const text = 'reprezentowana przez Annę Kowalczyk oraz Marka Zielińskiego';
    expect(containsName(text, 'Anna Kowalczyk')).toBe(true);
    expect(containsName(text, 'Marek Zieliński')).toBe(true);
    expect(containsName(text, 'Jan Nowak')).toBe(false);
  });

  it('nie składa osoby z imienia i nazwiska dwóch różnych osób', () => {
    const text = 'Annę Nowak reprezentuje w sprawie mecenas Jan Kowalski';
    expect(containsName(text, 'Anna Kowalska')).toBe(false);
  });

  it('łączy symbol waluty z kodem ISO', () => {
    expect(containsCurrency('100 zł', 'PLN')).toBe(true);
    expect(containsCurrency('100 zł', 'EUR')).toBe(false);
  });
});
