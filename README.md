# PDF Insight

Wczytuje plik PDF, streszcza go w 3-5 zdaniach i zamienia treść w dane JSON o stałym schemacie.

**Demo:** https://konithir.github.io/pdf-insight/

![Wynik analizy zmyślonej umowy z folderu samples](docs/wynik.jpg)

Na zrzucie: `samples/umowa-testowa.pdf`, publiczne demo, model `gpt-oss-20b` z Workers AI. Analiza umowy trwa zwykle 5-12 s, także 12-stronicowej.

## Jak to działa

```text
Przeglądarka (GitHub Pages)                    Cloudflare Worker
plik PDF -> pdf.js, a skan -> OCR
         -> usunięcie poleceń dla AI -- POST -> limity i walidacja
                                                model (Workers AI) -> JSON
sprawdzenie kwot, dat i nazw         <- wynik - Zod, jedna ponowna próba
widok, plik .json, historia
```

Plik nie opuszcza przeglądarki. Do Workera i modelu trafia odczytany z niego tekst.

| Folder           | Zawartość                                                    |
| ---------------- | ------------------------------------------------------------ |
| `shared/`        | schematy Zod wspólne dla strony i Workera                    |
| `src/lib/`       | odczyt PDF, OCR, filtr poleceń, sprawdzanie wyniku, historia |
| `src/api/`       | wywołanie Workera i walidacja odpowiedzi                     |
| `src/components` | widoki                                                       |
| `worker/src/`    | API: limity, prompt, model, walidacja schematu               |
| `tests/`         | testy Vitest                                                 |
| `evals/`         | pomiar jakości modelu na dokumentach ze znanymi faktami      |
| `samples/`       | zmyślona umowa z pułapkami: ukryte polecenie, waluty, skan   |

## Decyzje

- **Workers AI przez binding.** W projekcie nie ma klucza API, więc nie ma co wyciec.
- **Dwa równoległe pytania: o fakty i o opis.** Przy jednym wspólnym model skracał listę kwot i pomijał kary albo aneks. W obu pytaniach widzi całą umowę, do 60 tys. znaków. Dłuższy tekst jest dzielony na granicach stron, a opisy części scala osobne wywołanie.
- **Fakty sprawdza kod, nie model.** Kwota, data lub nazwa, której nie ma w tekście, wypada z wyniku. To samo dotyczy zdań podsumowania ze zmyśloną kwotą. Gdy po odrzuceniu zostaje ich za mało, aplikacja raz pyta model ponownie. Kwoty i daty mają numer strony (`sourcePage`).
- **Model zapasowy startuje po 8 s ciszy lub od razu po błędzie.** Wygrywa ten, który odpowie pierwszy. Worker kończy po 27 s, a przeglądarka po 30 s, razem z ewentualnym ponowieniem.
- **Sprawdzanie działa w przeglądarce.** Darmowy Worker ma 10 ms procesora na żądanie, a analiza tekstu 12 stron zajmowała ponad 40 ms.
- **Ukryte polecenia w PDF.** Trzy warstwy: wycięcie podejrzanych zdań, prompt traktujący dokument jako dane i sprawdzenie wyniku w tekście. Użytkownik widzi ostrzeżenie.
- **Skany.** OCR czyta do 3 stron w 8 sekund. Skanem jest też strona z obrazem i krótką stopką. Nieodczytana strona daje ostrzeżenie, także w pliku JSON (`warnings`).
- **Podsumowanie jako lista zdań.** Dzięki temu limit 3-5 zdań da się sprawdzić bez potykania się o „sp. z o.o.”.

## Bezpieczeństwo

- CORS tylko dla domeny demo, 5 analiz na minutę z jednego adresu IP, limit rozmiaru treści.
- Worker nie zapisuje dokumentów, a do logów trafia tylko typ błędu.
- Historia jest w `localStorage` i można ją wyczyścić.

## Uruchomienie lokalne

Wymagany Node 22 lub nowszy i darmowe konto Cloudflare.

```sh
npm ci
cp .env.example .env.local
npx wrangler login
npm run dev:api -- --var ALLOWED_ORIGINS:http://localhost:5173
npm run dev
```

Kontrola: `npm run lint`, `npm test`, `npm run build`.

Jakość modelu: `npm run eval` wysyła 3 zmyślone dokumenty do prawdziwego API i liczy, ile znanych faktów wróciło. Próg to 80% i 30 s. Nie działa w CI, bo zużywa dzienny limit AI.

| Zmienna           | Gdzie                                     | Znaczenie                        |
| ----------------- | ----------------------------------------- | -------------------------------- |
| `VITE_API_URL`    | `.env.local`, zmienna repozytorium GitHub | adres Workera, nie jest sekretem |
| `ALLOWED_ORIGINS` | `worker/wrangler.toml`                    | domeny, które mogą wywoływać API |

Wdrożenie: `npm run deploy:api`, zmienna repozytorium `VITE_API_URL`, potem push do `main` (GitHub Actions: lint, testy, build, deploy). Bez tej zmiennej strona nie jest publikowana.

## Znane ograniczenia

- Darmowy limit Workers AI jest dzienny i wystarcza na około 25 analiz umowy 12-stronicowej. Po jego wyczerpaniu aplikacja pokazuje komunikat.
- Limit żądań Cloudflare liczy osobno w każdej lokalizacji, więc jest przybliżony.
- Nagłówek `Origin` da się podrobić poza przeglądarką, więc obcy skrypt może zużyć dzienny limit AI. Na darmowym planie kończy się to komunikatem, nie rachunkiem. W wersji produkcyjnej dodałbym Turnstile.
- Historia w `localStorage` jest wspólna dla całej domeny `konithir.github.io`.
- Sprawdzenie w tekście potwierdza, że kwota istnieje, ale nie, że model dobrze ją opisał. Zdania bez kwot nie są sprawdzane.
- Data w kolejności amerykańskiej (3/12/2026) jest odrzucana, bo nie wiadomo, co jest dniem.
- Daty zapisane bez roku lub słownie („14 dni od zawarcia”) nie trafiają do wyniku.
- Silnik i pliki językowe OCR oraz dekodery skanów są pobierane z CDN jsDelivr.
- W skanie granice kolumn giną, więc „2 szt.” obok „400 zł” może zostać odczytane jako 2400 zł.
- Na długich umowach lista kwot bywa niepełna. Wynik pomaga czytać dokument, ale go nie zastępuje.
- Kwota równa liczbie z lat 1900-2099 wymaga waluty przy liczbie albo komórki tabeli, inaczej jest odrzucana jako rok.
- Limit to 300 stron i 240 tys. znaków.
