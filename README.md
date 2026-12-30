# Luneta 2.7.0

**Polski** · [English](docs/README.en.md) · [Русский](docs/README.ru.md)

Interfejs Codex CLI na **Windows 11 x64** po polsku, angielsku i rosyjsku. W jednym oknie możesz pracować nad kilkoma projektami, wracać do rozmów, planować zadania w kolejce i śledzić pracę agentów.

**[Pobierz instalator lub ZIP](https://lachaczm.github.io/Luneta/#pobierz)** · [Instrukcja](https://lachaczm.github.io/Luneta/instrukcja.html) · [Historia zmian](https://lachaczm.github.io/Luneta/#zmiany) · [Wydanie i sumy SHA-256](https://github.com/lachaczm/Luneta/releases/latest)

![Rozmowa w Lunecie i mapa agentów pracujących nad przykładowym katalogiem obserwacji](docs/assets/pl/agents.png)

## Pierwsze uruchomienie

1. Uruchom **instalator EXE** lub rozpakuj cały **ZIP** i otwórz `Luneta-win32-x64\Luneta.exe`. Oba warianty zawierają Codex CLI i korzystają z tych samych danych na danym koncie Windows.
2. Wybierz **Polski**. Odznacz **Zapamiętaj mój wybór**, jeśli chcesz decydować przy każdym uruchomieniu. Język zmienisz bez restartu w **Ustawienia → Wygląd**. Instrukcje dla modelu pozostaną bez zmian.
3. Wskaż istniejący **Profil CLI** albo wybierz **Własne API** i podaj nazwę dostawcy, adres bazowy, klucz oraz model. Usługa musi obsługiwać Responses API.
4. Kliknij **Zapisz i użyj**, otwórz folder projektu i opisz pierwsze zadanie.

> Instalator nie ma podpisu cyfrowego. Windows może wyświetlić ostrzeżenie. Przy ręcznym pobieraniu porównaj sumę SHA-256 pliku z wartością podaną w tym samym wydaniu na GitHubie.

## Praca z rozmową

- **Ctrl + K** otwiera historię. Wyszukaj rozmowę po tytule lub identyfikatorze.
- Kliknij ikonę obok kolejki lub naciśnij **Ctrl + Shift + K**, aby otworzyć **Centrum pracy**. Wyszukaj kartę po tytule, ścieżce projektu lub ID rozmowy. Filtry pokazują liczbę kart z trwającymi zadaniami, decyzjami, błędami, szkicami lub kolejką. Wybierz kartę strzałkami i naciśnij Enter, aby do niej przejść bez wysyłania szkicu.
- **Ctrl + F** wyszukuje tekst i nazwy załączników. Kliknij **Wczytaj starsze**, aby rozszerzyć wyszukiwanie bez utraty wybranego wyniku.
- **Ctrl + Q** otwiera kolejkę, w której możesz zmienić kolejność zadań lub wstrzymać ich wykonywanie.
- Gdy czytasz wcześniejsze wiadomości, przycisk **Nowa treść** pozwala przejść do dalszej części odpowiedzi. Wczytaną część rozmowy możesz zapisać w pliku Markdown. Jeśli są starsze wiadomości, możesz je doładować lub potwierdzić eksport częściowy.

## Zdjęcia i pliki z telefonu

Luneta 2.7.0 na Windows przyjmuje zdjęcia z galerii i aparatu oraz pliki z Lunety Android 1.2.0. Załączniki działają od wersji 2.6.0 na PC i 1.1.0 na telefonie. Z Lunetą 2.5.0 na PC lub 1.0.0 na telefonie możesz nadal wysyłać tekst.

- Zdjęcia PNG, JPEG i WebP: do 10 MiB. Pozostałe pliki dowolnego formatu: do 20 MiB. Do wiadomości dołączysz maksymalnie 6 materiałów o łącznej wielkości 32 MiB; dodaj też opis zadania. Obrazy wymagają modelu z obsługą obrazu.
- Telefon pokazuje lokalny podgląd wybranych materiałów, a rozmowa na PC ich nazwy i rodzaje. Luneta nie otwiera ani nie uruchamia przesłanych plików automatycznie.
- Transfer odbywa się w szyfrowanych porcjach. Po rozłączeniu lub restarcie hosta klient może wznowić go od potwierdzonego miejsca przez 24 godziny od rozpoczęcia. Niepewna wysyłka zadania wymaga sprawdzenia statusu; nie jest ponawiana automatycznie.
- Materiały oczekujące na wysłanie są szyfrowane na koncie Windows. Przy wysłaniu zadania kopia trafia do `.luneta/attachments/<identyfikator>/<nazwa>` we właściwym projekcie i pozostaje zwykłym plikiem projektu. Dostawca modelu otrzymuje załączniki wraz z zadaniem.
- Przełączenie projektu lub rozmowy nie przenosi rozpoczętego transferu. Cofnięcie udostępnienia blokuje dostęp, a odwołanie telefonu usuwa jego tymczasowe materiały.

## Luneta Android 1.2.0

Telefon z Androidem 8 lub nowszym łączy się przez internet z Twoim włączonym komputerem. Luneta i własny Codex CLI wykonują zadania na PC. Tekst wymaga Windows 2.5.0 lub nowszego, a zdjęcia i pliki — Windows 2.6.0 lub nowszego.

1. Pobierz i zainstaluj podpisany plik [Luneta-Android-1.2.0.apk](https://github.com/lachaczm/Luneta/releases/download/v2.7.0/Luneta-Android-1.2.0.apk). Android może poprosić o zgodę na instalację z przeglądarki. Aby zachować dane i parowanie, zainstaluj aktualizację bez usuwania poprzedniej wersji.
2. Na komputerze otwórz Ustawienia → Dostęp zdalny, zaznacz projekty i włącz połączenie. Wybierz Dodaj telefon.
3. W aplikacji Android wybierz język, zeskanuj kod QR lub wklej kod parowania. Potwierdź urządzenie w Lunecie na komputerze w ciągu pięciu minut.
4. Zezwól na powiadomienia, aby otrzymywać informacje o zakończonej odpowiedzi i oczekującej zgodzie. Dostęp do czatu działa również po odmowie powiadomień.
5. W rozmowie wybierz **Dodaj materiał**, następnie galerię, aparat lub pliki. Dotknij materiału, aby go obejrzeć; krzyżyk usuwa go ze szkicu. Dodaj opis zadania i wyślij. Postęp, anulowanie i wznowienie dotyczą wybranej rozmowy. Tekst i materiały pozostają do potwierdzenia wysyłki. [Pełna instrukcja Androida](android/README.md) opisuje też błędy, limity i sprawdzanie niepewnej wysyłki.

**Wyszukiwanie w czacie.** Dotknij lupy, aby przeszukać wczytane wiadomości i nazwy załączników. Strzałki przełączają pasujące wiadomości, zaczynając od najnowszej. Zamknij wyszukiwanie, aby wrócić do szkicu z zachowanym modelem i poziomem rozumowania. Strzałka w dół pod rozmową przenosi do najnowszej odpowiedzi. Ustawienia modelu otworzysz ikoną suwaków obok pola wiadomości.

Android obsługuje rozmowy, historię, udostępnione projekty, modele i poziom rozumowania, wskazówki, zatrzymywanie oraz zgody. Szkice telefonu są osobne od szkiców na PC. Po utracie połączenia wiadomość o niepotwierdzonym wysłaniu wymaga sprawdzenia statusu; aplikacja nie wysyła jej ponownie automatycznie.

Komputer i Luneta muszą działać oraz mieć internet. Przełączenie profilu CLI na PC zawiesza dostęp telefonu do poprzedniego profilu. Telefon można odwołać w ustawieniach dostępu zdalnego. Treść rozmów jest szyfrowana pomiędzy telefonem a PC; klucze dostawcy pozostają na PC. Przekaźnik obsługuje połączenia oraz tokeny powiadomień. Android 1.2 nie obejmuje kolejki ani mapy agentów.

## Aktualizacje i dane

Kliknij numer wersji w Lunecie lub otwórz **Ustawienia → Aktualizacje i zmiany**. Jeśli korzystasz z wersji 2.1.0, zakończ zadania, zamknij aplikację i zainstaluj nowe wydanie z pobranego pliku. Po aktualizacji wznów kolejkę ręcznie.

Wersja 2.4.0 instaluje się z pełnego pliku EXE. Przy kolejnych aktualizacjach Luneta wykorzystuje zapisany instalator (około 360 MB na dysku) i pobiera tylko brakujące fragmenty. Jeśli to niemożliwe, możesz pobrać pełny plik. Wersja zainstalowana pobiera w tle zmiany do 20 MB. Możesz wyłączyć tę opcję. Większe aktualizacje i pełny instalator wymagają kliknięcia. Luneta sprawdza podpis mapy OTA i sumę SHA-256 gotowego pliku. **Uruchom ponownie i zaktualizuj**.

Wybrany dostawca przetwarza wiadomości i załączniki oraz może naliczać opłaty. Luneta szyfruje ręcznie wpisane klucze na Twoim koncie Windows. Szyfrowanie Lunety nie obejmuje historii CLI ani plików Markdown zapisanych na dysku.
