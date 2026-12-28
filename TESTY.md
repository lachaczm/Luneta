# Testy bieżącej wersji Lunety

Przebiegi dla poszczególnych wersji i identyfikatory sprawdzonych commitów znajdują się w [GitHub Actions](https://github.com/lachaczm/Luneta/actions/workflows/luneta.yml).

Na Windows 11 x64 przygotuj Node.js 26 x64 z npm, Microsoft Edge oraz systemowe `curl.exe` i `tar.exe`. W katalogu z `package.json` uruchom po kolei `npm.cmd ci` i `npm.cmd run release:rehearse`. Pierwsza kompilacja wymaga połączenia z internetem, aby pobrać zależności, Codex CLI i NSIS. Próba obejmuje testy jednostkowe, pakowanie, porównanie sum po instalacji i rozpakowaniu ZIP, testy CLI, profili i interfejsu, przejście z instalatora 2.1.0 oraz podgląd strony offline z włączonym i wyłączonym JavaScriptem. Powstają instalator, ZIP i zestaw plików do wysyłki w katalogu `release/publish`.

Próba korzysta z profili testowych i lokalnych odpowiedzi API. Instalacja próbna tworzy skróty w osobnym katalogu. Test aktualizacji odtwarza pobieranie nowszej wersji na fikcyjnych danych oraz uruchamia prawdziwe instalatory w trybie izolowanym. Nie testuje zmian na pulpicie użytkownika, interakcji z filtrem SmartScreen ani płatnego API.

## Aktualizacje OTA od 2.4.0

Po zbudowaniu instalatora `npm.cmd run test:installer` sprawdza między innymi wycofanie podmiany przy zablokowanym pliku aplikacji. Następnie `npm.cmd run test:upgrade` sprawdza aktualizację z 2.1.0 i 2.3.0, zachowanie danych oraz utworzenie kopii instalatora do OTA.

W tym samym przebiegu `qa/ota.mjs` buduje tymczasową kolejną wersję, podpisuje jej mapę jednorazowym kluczem i symuluje odpowiedzi GitHuba na żądania zakresów bajtów. Test mierzy pobrane fragmenty razem z mapą, porównuje SHA-256 odtworzonego instalatora, instaluje go w izolacji i uruchamia aplikację. Po próbie usuwa tymczasową wersję. Wynik transferu zależy od zmian w danym wydaniu.

Właściwy podpis mapy OTA i jej wpis w `SHA256SUMS.txt` powstają w GitHub Actions podczas publikacji. Próba lokalna działa bez klucza wydania.

## Języki aplikacji i strony

W ramach próby wydania scenariusz `qa/languages.mjs` sprawdza wybór przed konfiguracją i powitaniem, zapamiętywanie, zmianę języka bez restartu, rosyjskie skróty oraz zachowanie formularza i szkicu. Scenariusz `qa/site.mjs` otwiera trzy wersje strony w Edge z JavaScriptem i bez niego, sprawdza pobieranie, szerokości ekranu, wybór języka i nawigację w instrukcji offline.

Po zbudowaniu interfejsu polecenie `node qa/gallery.mjs docs/assets` odświeża galerię i zrzuty do README na przykładowych danych w każdym języku.

## Płynność długich rozmów

Po `npm.cmd run package` wykonaj poniższe próby na tym samym komputerze. Na czas pomiarów pozostaw okno widoczne i nie uruchamiaj równolegle innych testów interfejsu.

```powershell
node qa/chat.mjs
node qa/view-performance.mjs
node qa/performance.mjs
```

- `chat` jest także częścią `test:gui`. Sprawdza ponowne użycie szkicu, przewijanie, doładowanie wyników Ctrl + F, aktualizacje starszych wiadomości i kolorowanie kodu po przerwaniu.
- `view-performance` porównuje przygotowanie pakietu widoku z algorytmem 2.2.0 przed przesłaniem do okna. Dla każdego fragmentu weryfikuje zgodność danych. Pokazuje medianę z pięciu prób po pominięciu dziesięciu pierwszych aktualizacji każdej próby.
- `performance` mierzy okno aplikacji w izolowanym profilu z symulatorem CLI. Opcjonalny pierwszy argument to ścieżka do porównywanego pliku Luneta.exe. Każdy wariant ze 100 i 200 zadaniami jest powtarzany pięć razy. Symulator wysyła 125 fragmentów kodu przez 5 s, a test wprowadza 25 znaków co 140 ms na karcie z odpowiedzią i na drugiej karcie.
- Raport `qa-results/performance-*.json` zawiera m.in. medianę p95 opóźnienia klawiszy oraz p95 ze wszystkich prób, odstępy między klatkami powyżej 50 ms, sumę czasu CPU procesów Lunety i ich pamięć prywatną na końcu pomiaru. Chromium zaokrągla czasy zdarzeń do 8 ms. Dla próbek poniżej progu raportowania przyjmujemy 16 ms. Porównuj również czas całej próby i najdłuższy odstęp między klatkami, bo długi przestój zmniejsza liczbę klatek.

### Wynik lokalny z 28 grudnia 2026 r.

Na tym samym komputerze porównaliśmy wersję 2.2.0 z 2.2.1. Tabela podaje medianę p95 opóźnienia klawiszy z pięciu prób każdego wariantu. Odpowiedź w tle oznacza pisanie w długiej rozmowie, gdy odpowiedź napływa w innej karcie.

| Liczba zadań | Karta z odpowiedzią | 2.2.0 | 2.2.1 |
| --- | --- | ---: | ---: |
| 100 | aktywna | 1120 ms | 32 ms |
| 100 | w tle | 328 ms | 24 ms |
| 200 | aktywna | 5280 ms | 32 ms |
| 200 | w tle | 5104 ms | 24 ms |

Wszystkie 20 prób w każdej wersji zachowało wpisany szkic oraz pełną odpowiedź. Wynik dotyczy symulatora i tej konfiguracji sprzętowej.

### Wynik 2.3.0 z 28 grudnia 2026 r.

Po dodaniu PL, EN i RU powtórzono wszystkie 20 prób symulatora na tym samym komputerze. Mediana p95 oraz p95 wszystkich klawiszy wyniosły 24 ms w każdej z czterech grup, dla 100 i 200 zadań na aktywnej karcie oraz przy odpowiedzi w tle. Każda próba zachowała szkic i odpowiedź. Mediana liczby odstępów między klatkami powyżej 50 ms wyniosła zero w każdej grupie.

## Archiwalny raport

# Luneta 2.1.0 · Universal Edition

**Raport z 27 grudnia 2026 r.** · Windows 11 x64, kompilacja 26340 · Electron 45.8.2 · Codex CLI 0.180.0 · Node.js 26.13.1

## Wyniki

| Zakres | Wynik | Co sprawdzono |
| --- | --- | --- |
| Kompilacja | OK | Kontrola typów, budowanie interfejsu i procesu głównego, pakowanie programu, NSIS i ZIP. |
| Testy jednostkowe | 68/68 | Profile, walidacja adresu, szyfrowanie i obsługa błędów zapisu, CLI, rozmowy, agenci, kolejka, szkice i odzyskiwanie połączenia. |
| Własne API | OK | Pierwszy start z pustą listą, brak uruchomionego CLI przed wyborem, HTTP 401, pobieranie i ręczny wybór modelu, potwierdzenie testu, zapis i restart, wiadomość z odpowiedzią strumieniową. |
| Rozdzielenie profili | OK | Zmiana adresu wymaga nowego klucza. Drugi dostawca ma osobne dane. Powrót przywraca rozmowę i szkic. Podczas zadania nie można usunąć aktywnego profilu. |
| Profil lokalny | OK | Wykrycie testowego profilu Codex po odświeżeniu, restart, dwie wiadomości z odrębnym uwierzytelnianiem i modelem spoza katalogu. Usunięcie profilu z Lunety pozostawiło plik konfiguracji CLI bez zmian. |
| CLI i dane | OK | Rzeczywisty dołączony proces CLI, Responses API z SSE na lokalnym serwerze, wznowienie wątku i brak klucza w środowisku testowego polecenia PowerShell. W sprawdzonym katalogu danych nie znaleziono testowych kluczy w UTF-8 ani UTF-16LE. Program zachował uszkodzony plik profili. |
| Interfejs | 11/11 | Uruchamianie i zamykanie, wyszukiwanie plików, obsługa HTTP 503, menu modeli, dopisywanie do zadania, utrata CLI, układ okna, projekty, kolejka, obrazy, eksport Markdown, preferencje, agenci i animacje Ultra oraz Persistent. |
| Instalacja i deinstalacja | OK | Instalacja w oddzielnym katalogu z polskimi znakami, kontrola dwóch skrótów, test kreatora i profili na zainstalowanym EXE, ponowna instalacja, naprawa pliku, usunięcie programu, zachowanie obcego pliku i skrótu, odmowa nadpisania zajętego katalogu. |
| Zgodność wydania | 88/88 | Sumy SHA-256 wszystkich plików aplikacji po instalacji oraz po rozpakowaniu ZIP zgadzają się ze spisem wygenerowanym po kompilacji. |
| Kod źródłowy | OK | W osobnej kopii przygotowano CLI z archiwum w pamięci podręcznej, ponownie sprawdzono start skryptu, komunikację CLI, instalację zależności offline, typy, kompilację i 68 testów. |

W pierwszym pełnym przebiegu podczas kompresji test obsługi HTTP 503 wykonał wszystkie sprawdzenia funkcjonalne, po czym zamknięcie procesu przekroczyło limit 12 sekund. Dwie osobne powtórki i kolejny pełny przebieg 11 scenariuszy zakończyły się powodzeniem przy tym samym limicie.

## Zakres i ograniczenia

- Użyto tymczasowych katalogów, fikcyjnych kluczy, lokalnego serwera HTTP i symulatorów zdarzeń CLI. Testy nie korzystały z płatnego API ani z prywatnej konfiguracji autora. Zachowanie wobec konkretnej zewnętrznej usługi wymaga sprawdzenia na koncie odbiorcy. Własne API wymaga zgodności z Responses API. Dostępność agentów, obrazów oraz trybów rozumowania zależy od CLI i modelu.
- Scenariusze interfejsu obejmowały gotowy program, testy okna w Electron oraz wybrane komponenty w Edge z WebGL. Sprawdzono prezentację zdarzeń agentów i animacje. Nie mierzono, jak często zewnętrzny model deleguje zadania.
- Instalator testowano w trybie izolowanym na istniejącym Windows 11. Skróty powstały w katalogu próbnym. Nie sprawdzano interaktywnej instalacji na czystej maszynie wirtualnej, wpisu w HKCU ani zapisu na rzeczywistym pulpicie i w menu Start. Instalator nie ma podpisu Authenticode.
- Sprawdzono listę plików programu, zawartość pakietu aplikacji i źródła pod kątem danych profili, ścieżek użytkownika i osadzonych adresów usług. Do wydania nie włączono folderów danych użytkownika, logów, testowych katalogów roboczych ani pamięci podręcznej narzędzi. Sumy EXE wersji 2.0 i jej dotychczasowego skrótu pozostały bez zmian.

## Powtórzenie testów

W PowerShell przejdź do katalogu projektu z plikiem `package.json`. Testy komponentów używają Microsoft Edge lub kanału wskazanego przez `LUNETA_BROWSER`.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run package
npm.cmd run installer
npm.cmd run test:cli
npm.cmd run test:profiles
npm.cmd run test:gui
npm.cmd run test:installer
```

Uruchamiaj zestawy kolejno. Ostatni test ponownie sprawdza kreator w zainstalowanej kopii. Dane pomocnicze i zrzuty testów interfejsu powstają w katalogach `qa-results`.
