# Luneta · Universal Edition

**[Oficjalna strona Lunety](https://lachaczm.github.io/Luneta/)**

Luneta to polska aplikacja do pracy z Codex CLI na Windows 11 x64. Otwieraj projekty, wznawiaj rozmowy, układaj zadania w kolejce i obserwuj pracę agentów w jednym oknie.

**[Pobierz instalator lub ZIP dla Windows 11 x64](https://lachaczm.github.io/Luneta/#pobierz)** &nbsp; · &nbsp; [Najnowsze wydanie i sumy SHA-256 na GitHubie](https://github.com/lachaczm/Luneta/releases/latest)

Instalator zawiera Codex CLI i Electron. Przy pierwszym uruchomieniu wybierz lokalny profil CLI albo wpisz nazwę swojego dostawcy, adres bazowy, klucz i model. Własny dostawca musi obsługiwać **Responses API**. Koszty zależą od wybranej usługi.

![Pierwsze uruchomienie Lunety z wyborem własnego API lub profilu CLI](docs/pierwszy-start.png)

[Instrukcja użytkownika](https://lachaczm.github.io/Luneta/instrukcja.html) · [Historia zmian](https://lachaczm.github.io/Luneta/#zmiany) · [Raport z testów](TESTY.md)

## Instalacja i pierwsze uruchomienie

- Uruchom **instalator EXE**, aby zainstalować program w `%LOCALAPPDATA%\Programs\Luneta Universal` dla bieżącego użytkownika. Skróty **Luneta Universal** znajdziesz na pulpicie i w menu Start. Deinstalator `Uninstall.exe` zachowuje dane użytkownika.
- Jeśli wolisz **wersję przenośną**, rozpakuj całe archiwum ZIP i uruchom `Luneta-win32-x64\Luneta.exe`. Zachowaj wszystkie pliki i podkatalogi. Oba warianty używają tych samych danych na danym koncie Windows.

### Aktualizacje

Z wersji 2.1.0 przejdź na nowe wydanie ręcznie. Zakończ zadania, zamknij Lunetę i uruchom pobrany instalator lub rozpakuj nowy ZIP w osobnym folderze. Zachowasz profile i ustawienia na tym samym koncie Windows.

Od 2.2.0 kliknij numer wersji lub otwórz **Ustawienia → Aktualizacje i zmiany**. Możesz wyłączyć automatyczne sprawdzanie wydań na GitHubie albo sprawdzić je od razu. Pobieranie zaczyna się po kliknięciu. Po weryfikacji SHA-256 wybierz **Zamknij i zainstaluj** lub otwórz folder z pobranym ZIP. Kolejkę po aktualizacji wznów ręcznie.

Instalator nie ma podpisu Authenticode. Windows może wyświetlić ostrzeżenie. Przy pobieraniu przez przeglądarkę porównaj wynik `Get-FileHash -Algorithm SHA256 -LiteralPath ".\nazwa-pobranego-pliku.exe"` z sumą z tego samego wydania. Zgodność sum potwierdza integralność pliku. Wydawcę weryfikuje podpis cyfrowy.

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

- `%APPDATA%\Luneta-2.1\profiles.bin` przechowuje zaszyfrowaną listę profili i klucze wpisane ręcznie. Szyfrowanie korzysta z konta Windows. Nie przenoś tego pliku do innego użytkownika. Od wersji 2.1 nazwa katalogu pozostaje taka sama przy aktualizacji.
- Każdy profil ma własny folder `%APPDATA%\Luneta-2.1\profiles\<UUID>`. Plik `luneta.json` zawiera jawne ustawienia, szablony, ścieżki projektów i przypięcia. Plik `workspace.bin` przechowuje zaszyfrowane karty, szkice, załączniki i kolejkę. Wyłączenie zapisu po potwierdzeniu usuwa ten plik. Przy błędzie odczytu Luneta chroni poprzedni zapis przed nadpisaniem.
- Historią rozmów zarządza CLI. Własne API używa oddzielnego katalogu CLI. Przy wybraniu istniejącego profilu jego historia jest wspólna z innymi klientami. Zmiana nazwy i archiwizacja wątku dotyczą również tych klientów. Wiadomości i załączniki przetwarza skonfigurowany dostawca. Historia CLI i eksporty Markdown pozostają poza szyfrowaniem Lunety. Nie umieszczaj sekretów w poleceniach, szablonach ani załącznikach.
- Jednocześnie może trwać jedno główne zadanie oraz praca jego agentów. Dostępne poziomy rozumowania, obrazy i delegowanie zależą od profilu, CLI i modelu. Panel **Agenci** pokazuje zdarzenia z CLI. **Ustawienia → Animacje** umożliwiają lokalny podgląd efektów Ultra i Persistent.
- `Ctrl + K` otwiera historię, `Ctrl + Q` kolejkę, a `Ctrl + F` wyszukuje tekst i nazwy załączników w rozmowie. Przycisk **Wczytaj starsze** poszerza wyszukiwanie bez utraty zaznaczonego wyniku. Eksport Markdown obejmuje wczytaną część rozmowy i nazwy załączników.
- Gdy czytasz wcześniejsze wiadomości, przycisk **Nowa treść** pozwala wrócić na koniec napływającej odpowiedzi. Kod pojawia się od razu, a kolorowanie składni po domknięciu bloku lub zakończeniu odpowiedzi.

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

### Strona i historia zmian

Wersję aplikacji określa `package.json`. Przy każdym wydaniu dodaj na początku `changelog.json` wpis z tym samym numerem, datą, nazwą oraz listami nowości, poprawek i usuniętych funkcji. Puste listy pozostają ukryte. Aplikacja i strona korzystają z tej samej historii.

Generator pobiera numer wersji, nazwy, adresy i rozmiary plików z metadanych wydania. Szablon w `docs` zachowuje działające odnośniki do pierwszego wydania Universal. Gotowa strona powstaje w oddzielnym, pustym katalogu. Nie trzeba ręcznie aktualizować szablonu, instrukcji ani README. Aby sprawdzić podgląd w Edge bez dostępu do sieci, użyj zapisanej odpowiedzi REST GitHuba dla danego wydania i odpowiadającego mu pliku historii.

```powershell
node scripts/site.mjs release.json release/site changelog.json
node qa/site.mjs release/site
```

### Publikacja w GitHub Actions

W repozytorium wybierz **Actions → Luneta → Run workflow** na gałęzi `main`. Zwykły push niczego nie publikuje. Numer w `package.json` oraz pliku blokady podbij poleceniem `npm version --no-git-tag-version patch` lub `minor`. Opis zmian napisz po polsku razem z kodem w `changelog.json`. Przed wydaniem zapisz te pliki w repozytorium.

- **proba** uruchamia pełną kompilację i testy na Windows, sprawdza przesłane pliki w Linuksie i przygotowuje pakiet strony. Nie tworzy tagu ani publicznego wydania i nie zmienia strony.
- **wydanie** po testach sprawdza, czy `main` nadal wskazuje ten sam commit. Tworzy szkic, porównuje rozmiary i SHA-256 plików na GitHubie, a następnie publikuje wersję i wdraża stronę bez drugiego potwierdzenia. Gotowa strona przechodzi porównanie z wydaniem.
- **strona** odbudowuje stronę z ostatniego publicznego wydania. Użyj po błędzie wdrożenia lub zmianie wyglądu strony. Jeśli wysyłanie zatrzymało się na szkicu, sprawdź jego stan w Releases. Proces nie nadpisze istniejącego szkicu ani tagu.

W **Settings → Pages** źródłem musi być **GitHub Actions**. Lokalna próba w Windows po instalacji zależności to `npm run release:rehearse`.

## Organizacja kodu

| Ścieżka | Odpowiedzialność |
| --- | --- |
| `src/profiles.ts`, `src/main/profiles.ts` | Kontrakt profili, walidacja, szyfrowanie, lista modeli i test API. |
| `src/main/transport.ts`, `rpc.ts` | Wykrywanie profili, uruchamianie CLI i komunikacja JSON-RPC. |
| `src/main/main.ts`, `preload.ts`, `src/shared.ts` | Okno Electron, zmiana profilu, zapis danych i komunikacja z interfejsem. |
| `src/main/updates.ts`, `src/updates.ts` | Sprawdzanie wydań, pobieranie plików i weryfikacja. |
| `changelog.json`, `scripts/site.mjs`, `docs` | Historia zmian w aplikacji, generator strony i szablon. |
| `src/main/controller.ts`, `workspace.ts`, `recovery.ts` | Rozmowy, karty, kolejka, zgody i obsługa utraty połączenia. |
| `src/ui` | Kreator, ustawienia, historia, czat, inspektor, mapa agentów i animacje. |
| `scripts` | Kompilacja, pakowanie aplikacji, przygotowanie instalatora i ZIP. |
