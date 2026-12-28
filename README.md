# Luneta 2.4.0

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
- **Ctrl + F** wyszukuje tekst i nazwy załączników. Kliknij **Wczytaj starsze**, aby rozszerzyć wyszukiwanie bez utraty wybranego wyniku.
- **Ctrl + Q** otwiera kolejkę, w której możesz zmienić kolejność zadań lub wstrzymać ich wykonywanie.
- Gdy czytasz wcześniejsze wiadomości, przycisk **Nowa treść** pozwala przejść do dalszej części odpowiedzi. Wczytaną część rozmowy możesz zapisać w pliku Markdown. Jeśli są starsze wiadomości, możesz je doładować lub potwierdzić eksport częściowy.

## Aktualizacje i dane

Kliknij numer wersji w Lunecie lub otwórz **Ustawienia → Aktualizacje i zmiany**. Jeśli korzystasz z wersji 2.1.0, zakończ zadania, zamknij aplikację i zainstaluj nowe wydanie z pobranego pliku. Po aktualizacji wznów kolejkę ręcznie.

Wersja 2.4.0 instaluje się z pełnego pliku EXE. Przy kolejnych aktualizacjach Luneta wykorzystuje zapisany instalator (około 360 MB na dysku) i pobiera tylko brakujące fragmenty. Jeśli to niemożliwe, możesz pobrać pełny plik. Wersja zainstalowana pobiera w tle zmiany do 20 MB. Możesz wyłączyć tę opcję. Większe aktualizacje i pełny instalator wymagają kliknięcia. Luneta sprawdza podpis mapy OTA i sumę SHA-256 gotowego pliku. **Uruchom ponownie i zaktualizuj**.

Wybrany dostawca przetwarza wiadomości i załączniki oraz może naliczać opłaty. Luneta szyfruje ręcznie wpisane klucze na Twoim koncie Windows. Szyfrowanie Lunety nie obejmuje historii CLI ani plików Markdown zapisanych na dysku.
