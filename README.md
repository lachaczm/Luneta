# Luneta 2.1.0 · Universal Edition

**[Oficjalna strona Lunety](https://lachaczm.github.io/Luneta/)**

Luneta to polska aplikacja do pracy z Codex CLI na Windows 11 x64. Otwieraj projekty, wznawiaj rozmowy, układaj zadania w kolejce i obserwuj pracę agentów w jednym oknie.

**[Pobierz instalator dla Windows 11 x64 · 359 MB](https://github.com/lachaczm/Luneta/releases/download/v2.1.0/Luneta-2.1-Setup.exe)** &nbsp; · &nbsp; [Wersja przenośna ZIP](https://github.com/lachaczm/Luneta/releases/download/v2.1.0/Luneta-2.1-Portable.zip) &nbsp; · &nbsp; [Wszystkie pliki wydania](https://github.com/lachaczm/Luneta/releases/tag/v2.1.0)

Instalator zawiera Codex CLI i Electron. Przy pierwszym uruchomieniu wybierz lokalny profil CLI albo wpisz nazwę swojego dostawcy, adres bazowy, klucz i model. Własny dostawca musi obsługiwać **Responses API**. Koszty zależą od wybranej usługi.

![Pierwsze uruchomienie Lunety z wyborem własnego API lub profilu CLI](docs/pierwszy-start.png)

[Pobierz instrukcję offline](https://github.com/lachaczm/Luneta/releases/download/v2.1.0/Luneta-2.1-Instrukcja.html) · [Zmiany w wersji 2.1](ZMIANY.md) · [Raport z testów](TESTY.md) · [Sumy SHA-256](https://github.com/lachaczm/Luneta/releases/download/v2.1.0/Luneta-2.1-SHA256.txt)

## Instalacja i pierwsze uruchomienie

- **Instalator**. Uruchom `Luneta-2.1-Setup.exe`. Program trafi do `%LOCALAPPDATA%\Programs\Luneta Universal` bieżącego użytkownika. Skróty **Luneta Universal** znajdziesz na pulpicie i w menu Start. Deinstalator `Uninstall.exe` zachowuje dane użytkownika.
- **ZIP**. Rozpakuj cały `Luneta-2.1-Portable.zip` i uruchom `Luneta-win32-x64\Luneta.exe`. Zachowaj wszystkie pliki i podkatalogi. Oba warianty używają tych samych danych na danym koncie Windows. Wydanie nie ma podpisu Authenticode.

### Własne API

1. Wybierz **Własne API**. Wpisz własną **Nazwę dostawcy** i podany przez niego **Adres bazowy API**, np. `https://api.example.com/v1`. To przykładowy adres. Zastąp go adresem zaufanej usługi obsługującej **Responses API**. Sama obsługa Chat Completions jest niewystarczająca.
2. Użyj HTTPS. HTTP działa tylko dla `localhost`, `127.0.0.1` i `[::1]`. Pomiń końcówki `/responses`, `/models` i `/chat/completions`, parametry zapytania, fragmenty oraz dane logowania w adresie.
3. Wklej **Klucz API**. Wpisz identyfikator w polu **Model** lub wybierz **Pobierz modele** i skorzystaj z listy. Pobieranie wywołuje `GET /models` z kluczem. Przy braku listy możesz wpisać identyfikator ręcznie.
4. Opcjonalnie kliknij **Testuj połączenie** i sprawdź adres. Dopiero **Wyślij test** kieruje krótkie polecenie do `POST /responses`. **Dostawca może naliczyć opłatę.**
5. Wybierz **Zapisz i użyj**. Stan **Połączono** potwierdza działanie lokalnego CLI. Dostęp usługi, limity i koszty zależą od dostawcy. Otwórz folder i wpisz zadanie.

### Istniejący profil CLI

Wybierz **Profil CLI** i wskaż pozycję na liście **Wykryty profil CLI**. W razie potrzeby użyj **Odśwież listę**. Luneta wykrywa lokalny profil Codex w `CODEX_HOME` lub domyślnie `%USERPROFILE%\.codex`. Obsługuje też opcjonalny profil Xingchi z własnym lokalnym launcherem. Wykrywanie sprawdza obecność plików. Aby użyć wskazanej konfiguracji i historii, sprawdź nazwę dostawcy i kliknij **Zapisz i użyj**. Logowanie i klucze tego profilu pozostają w CLI. Zamknij pracę nad tą samą rozmową w innych klientach przed jej wznowieniem w Lunecie.

### Zarządzanie profilami

Kliknij dostawcę w lewym dolnym rogu lub otwórz **Ustawienia → Dostawcy i profile** (`Ctrl + ,`). Możesz dodać maksymalnie 50 profili. Zapis aktywuje edytowany profil. Przy tym samym adresie puste pole klucza zachowa dotychczasowy klucz. Zmiana adresu wymaga nowego klucza i tworzy oddzielny profil. Dane poprzedniego profilu pozostają w nim dostępne.

Przełączaj profile między zadaniami. Przy wyłączonym zapisie szkiców zachowaj potrzebną treść, wyczyść szkice i opróżnij kolejkę lub włącz zapis. Po powrocie do profilu sprawdź i wznów kolejkę ręcznie. Usunięcie profilu usuwa jego wpis w Lunecie. Katalog sesji pozostaje na dysku. Dane istniejącego CLI pozostają bez zmian.

## Dane i możliwości

- `%APPDATA%\Luneta-2.1\profiles.bin` przechowuje zaszyfrowaną listę profili i klucze wpisane ręcznie. Szyfrowanie korzysta z konta Windows. Nie przenoś tego pliku do innego użytkownika. Wersja 2.1 ma oddzielny katalog danych względem poprzednich wydań.
- Każdy profil ma własny folder `%APPDATA%\Luneta-2.1\profiles\<UUID>`. Plik `luneta.json` zawiera jawne ustawienia, szablony, ścieżki projektów i przypięcia. Plik `workspace.bin` przechowuje zaszyfrowane karty, szkice, załączniki i kolejkę. Wyłączenie zapisu po potwierdzeniu usuwa ten plik. Przy błędzie odczytu Luneta chroni poprzedni zapis przed nadpisaniem.
- Historią rozmów zarządza CLI. Własne API używa oddzielnego katalogu CLI. Przy wybraniu istniejącego profilu jego historia jest wspólna z innymi klientami. Zmiana nazwy i archiwizacja wątku dotyczą również tych klientów. Wiadomości i załączniki przetwarza skonfigurowany dostawca. Historia CLI i eksporty Markdown pozostają poza szyfrowaniem Lunety. Nie umieszczaj sekretów w poleceniach, szablonach ani załącznikach.
- Jednocześnie może trwać jedno główne zadanie oraz praca jego agentów. Dostępne poziomy rozumowania, obrazy i delegowanie zależą od profilu, CLI i modelu. Panel **Agenci** pokazuje zdarzenia z CLI. **Ustawienia → Animacje** umożliwiają lokalny podgląd efektów Ultra i Persistent.
- `Ctrl + K` otwiera historię, `Ctrl + Q` kolejkę, a `Ctrl + F` wyszukuje we wczytanych wiadomościach. Przed eksportem długiej rozmowy wczytaj potrzebne starsze wiadomości. Plik Markdown zawiera nazwy załączników.

## Budowanie w Windows 11 x64

Uruchom PowerShell w głównym katalogu projektu z plikiem `package.json`. Potrzebne są Node.js 26 x64, npm, systemowe `curl.exe` i `tar.exe` oraz dostęp do sieci. Przed ponownym pakowaniem zamknij aplikację uruchomioną z katalogu wynikowego.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run package
npm.cmd run installer
```

Polecenie `package` sprawdza typy, kompiluje aplikację i przygotowuje `release\Luneta-win32-x64\Luneta.exe` oraz spis plików `release\payload.json`. Polecenie `installer` sprawdza spis i tworzy w `release` instalator oraz ZIP. Skrypty pobierają pakiet Codex CLI 0.180.0 z GitHub, NSIS 3.13 z SourceForge oraz licencje do `..\build-tools`. Przed użyciem sprawdzają SHA-256. Odbiorca gotowego wydania nie musi instalować narzędzi programistycznych.

Po `npm.cmd ci` można też uruchomić projekt bez budowania instalatora przez `npm.cmd start`. Przy pierwszym starcie skrypt przygotowuje CLI w `..\build-tools\cli`. Jeżeli ten folder zawiera niepełną lub inną wersję CLI, przenieś go w inne miejsce przed kolejną próbą. Uruchomiona w ten sposób aplikacja używa tego samego katalogu danych co wydanie 2.1.

Do testu instalatora służy `npm.cmd run test:installer`. Szczegóły testów i ich zakres zawiera [TESTY.md](TESTY.md).

## Organizacja kodu

| Ścieżka | Odpowiedzialność |
| --- | --- |
| `src/profiles.ts`, `src/main/profiles.ts` | Kontrakt profili, walidacja, szyfrowanie, lista modeli i test API. |
| `src/main/transport.ts`, `rpc.ts` | Wykrywanie profili, uruchamianie CLI i komunikacja JSON-RPC. |
| `src/main/main.ts`, `preload.ts`, `src/shared.ts` | Okno Electron, zmiana profilu, zapis danych i komunikacja z interfejsem. |
| `src/main/controller.ts`, `workspace.ts`, `recovery.ts` | Rozmowy, karty, kolejka, zgody i obsługa utraty połączenia. |
| `src/ui` | Kreator, ustawienia, historia, czat, inspektor, mapa agentów i animacje. |
| `scripts` | Kompilacja, pakowanie aplikacji, przygotowanie instalatora i ZIP. |
