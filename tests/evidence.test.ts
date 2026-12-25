import { describe, expect, it } from 'vitest';
import {
  containsCurrency,
  containsDate,
  containsName,
  findAmounts,
  hasMoney,
} from '../src/lib/evidence';

const containsMoney = (text: string, value: number, currency: string) =>
  hasMoney(findAmounts(text), value, currency);

describe('hasMoney', () => {
  it.each([
    ['wynosi 184 500,00 zł', 184500, 'PLN'],
    ['wynosi 184\u00a0500 zł', 184500, 'PLN'],
    ['łącznie (295\n200,00 zł)', 295200, 'PLN'],
    ['EUR 1,234.50 total', 1234.5, 'EUR'],
    ['Razem 1.234,56 PLN', 1234.56, 'PLN'],
    ['stawka 1,15 zł/km', 1.15, 'PLN'],
    ['hosting $890 miesięcznie', 890, 'USD'],
    ['cena 500,- zł', 500, 'PLN'],
    ['ryczałt 890 zł', 890, 'PLN'],
    ['ryczałt 500 (pięćset) zł', 500, 'PLN'],
    ['ryczałt 890 netto PLN', 890, 'PLN'],
    ['wzrost o 4,2 mln zł', 4_200_000, 'PLN'],
    ['dotacja 100 tys. zł', 100_000, 'PLN'],
    ['EUR 2 000 PLN 8 600', 2000, 'EUR'],
    ['EUR 2 000 PLN 8 600', 8600, 'PLN'],
    ['korekta: -1 230,00 PLN', -1230, 'PLN'],
    ['cena 700 SEK', 700, 'SEK'],
    ['energia 0,4567 zł/kWh', 0.4567, 'PLN'],
    ['opłata 0,125 zł', 0.125, 'PLN'],
    ['limit 0,5 mln zł', 500_000, 'PLN'],
    ['limit 5 milionów zł', 5_000_000, 'PLN'],
    ['Kwota (PLN): 500', 500, 'PLN'],
    ['Razem do zapłaty 123,00', 123, 'PLN'],
    // Tabele, w których waluta jest tylko w nagłówku.
    ['(PLN) 1 usługa 500,00 23% 115,00 615,00', 500, 'PLN'],
    ['1 55 350,00 23% 12 730,50', 55350, 'PLN'],
    ['Usługa | 2 | 400,00 zł | 800,00 zł', 400, 'PLN'],
    ['100 000 | 200 000', 200_000, 'PLN'],
    ['Kwoty w PLN: | 500 | 115 | 615', 615, 'PLN'],
    ['od 100 do 200 zł', 100, 'PLN'],
    ['NIP 5252248481 500,00 zł', 500, 'PLN'],
    ['Rok 2024 150 000 zł', 150_000, 'PLN'],
    ['100 US$', 100, 'USD'],
  ])('potwierdza „%s”: %d %s', (text, value, currency) => {
    expect(containsMoney(text, value, currency)).toBe(true);
  });

  it.each([
    ['fragment większej kwoty', 'wynosi 184 500,00 zł', 500, 'PLN'],
    ['fragment po złamaniu wiersza', '295\n200,00 zł', 200, 'PLN'],
    ['fragment dłuższego numeru', 'numer 1184500', 184500, 'PLN'],
    ['inne grosze', 'wynosi 184 500,50 zł', 184500, 'PLN'],
    ['numer punktu', '1. Ryczałt wynosi 184 500 zł', 1, 'PLN'],
    ['numer punktu za kwotą', 'wynosi 500 zł 2. Licencja', 2, 'PLN'],
    ['inną walutę', 'licencja 10 000 EUR, serwis 500 PLN', 10_000, 'PLN'],
    ['zgubiony skrót „mln”', 'wzrost o 4,2 mln zł', 4.2, 'PLN'],
    ['zgubiony minus', 'korekta: -1 230,00 PLN', 1230, 'PLN'],
    ['liczbę sklejoną z ilością', 'Usługa | 2 | 400,00 zł', 2400, 'PLN'],
    ['numer wiersza w tabeli', '1 | Usługa | 400,00 zł', 1, 'PLN'],
    ['„zł” na początku innego słowa', '500 złożonych zamówień', 500, 'PLN'],
    ['procent', 'rabat 12,50%', 12.5, 'PLN'],
    ['datę', 'dnia 12.03.2026', 12.03, 'PLN'],
  ])('odrzuca %s', (_name, text, value, currency) => {
    expect(containsMoney(text, value, currency)).toBe(false);
  });
});

describe('containsDate', () => {
  it.each([
    '12.03.2026 r.',
    '2026-03-12',
    '12 marca\n2026 r.',
    'March 12, 2026',
    '12. März 2026',
    '12 III 2026',
    '12th of March 2026',
  ])('rozpoznaje zapis „%s”', (text) => expect(containsDate(text, '2026-03-12')).toBe(true));

  it.each(['12.03.26', '12 mar 2026', '12-31.03.2026', 'od 12 do 31 marca 2026'])(
    'rozpoznaje skrót lub zakres „%s”',
    (text) => expect(containsDate(text, '2026-03-12')).toBe(true),
  );

  it('czyta zakres z dwoma miesiącami', () => {
    expect(containsDate('12.03–15.04.2026', '2026-03-12')).toBe(true);
    expect(containsDate('12.03–15.04.2026', '2026-04-15')).toBe(true);
    expect(containsDate('12.03–15.04.2026', '2026-04-03')).toBe(false);
  });

  it('nie myli dnia 12 z dniem 2', () => {
    expect(containsDate('12.03.2026', '2026-03-02')).toBe(false);
  });

  it('nie zgaduje stulecia, gdy rok ma dwie cyfry', () => {
    expect(containsDate('zawarto 12.03.26 r.', '2026-03-12')).toBe(true);
    expect(containsDate('zawarto 12.03.26 r.', '1926-03-12')).toBe(false);
    expect(containsDate('zawarto 12.03.26 r.', '2126-03-12')).toBe(false);
  });
});

describe('containsName i containsCurrency', () => {
  it('dopasowuje odmienione nazwisko, ale nie obce', () => {
    const text = 'reprezentowana przez Annę Kowalczyk oraz Marka Zielińskiego';
    expect(containsName(text, 'Anna Kowalczyk')).toBe(true);
    expect(containsName(text, 'Marek Zieliński')).toBe(true);
    expect(containsName(text, 'Jan Nowak')).toBe(false);
  });

  it.each([
    ['przez Jana Nowaka', 'Jan Nowak'],
    ['przez Panią Ewę Lis', 'Ewa Lis'],
    ['z Adamem Krawcem', 'Adam Krawiec'],
    ['Orlen Spółką Akcyjną', 'Orlen S.A.'],
    ['Orlen SA', 'Orlen S.A.'],
    ['ABC spółka z o.o.', 'ABC sp. z o.o.'],
    ['Annę Kowal-\nczyk', 'Anna Kowalczyk'],
    ['Pawłowi Kowalskiemu', 'Paweł Kowalski'],
    ['Janowi Nowakowi', 'Jan Nowak'],
    ['z Julią Mazur i Ewą Zielińską', 'Ewa Zielińska'],
  ])('rozpoznaje odmianę: %s', (text, name) => {
    expect(containsName(text, name)).toBe(true);
  });

  it('nie myli podobnych nazwisk ani powtórzonego imienia', () => {
    expect(containsName('Jan Nowak', 'Jan Nowacki')).toBe(false);
    expect(containsName('Jan Kowalski', 'Jan Jan')).toBe(false);
    expect(containsName('Jan Kowalski', 'Jan Kowal')).toBe(false);
    expect(containsName('Janusz Nowak', 'Jan Nowak')).toBe(false);
  });

  it('nie składa osoby z imienia i nazwiska dwóch różnych osób', () => {
    const text = 'Annę Nowak reprezentuje w sprawie mecenas Jan Kowalski';
    expect(containsName(text, 'Anna Kowalska')).toBe(false);
  });

  it('łączy symbol waluty z kodem ISO', () => {
    expect(containsCurrency('100 zł', 'PLN')).toBe(true);
    expect(containsCurrency('100 zł', 'EUR')).toBe(false);
    expect(containsCurrency('termin złożenia oferty', 'PLN')).toBe(false);
  });
});

describe('hasMoney i lata', () => {
  it('nie bierze roku za kwotę, ale przyjmuje taką cenę z walutą lub z tabeli', () => {
    const isPaid = (text: string) => hasMoney(findAmounts(text), 2026, 'PLN');
    expect(isPaid('Rok realizacji: 2026. Cena wynosi 500 PLN.')).toBe(false);
    expect(isPaid('Etap 1 | 30 maja 2026 | 500,00 zł')).toBe(false);
    expect(isPaid('Cena wynosi 2026 PLN.')).toBe(true);
    expect(isPaid('Usługa | 2026 | 23%')).toBe(true);
  });
});

describe('duże dokumenty', () => {
  it('radzi sobie z długim ciągiem liczb bez jednostek', () => {
    expect(findAmounts('111 '.repeat(30_000)).length).toBeGreaterThan(1000);
  });
});
