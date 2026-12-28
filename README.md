# Luneta

Polski interfejs dla Codex CLI na **Windows 11 x64**. W jednym oknie możesz pracować nad kilkoma projektami, wracać do rozmów, planować zadania w kolejce i śledzić pracę agentów.

**[Pobierz instalator lub ZIP](https://lachaczm.github.io/Luneta/#pobierz)** · [Instrukcja](https://lachaczm.github.io/Luneta/instrukcja.html) · [Historia zmian](https://lachaczm.github.io/Luneta/#zmiany) · [Wydanie i sumy SHA-256](https://github.com/lachaczm/Luneta/releases/latest)

![Rozmowa w Lunecie i mapa agentów pracujących nad przykładowym katalogiem obserwacji](docs/assets/agents.png)

## Pierwsze uruchomienie

1. Uruchom **instalator EXE** lub rozpakuj cały **ZIP** i otwórz `Luneta-win32-x64\Luneta.exe`. Oba warianty zawierają Codex CLI i korzystają z tych samych danych na danym koncie Windows.
2. Wskaż istniejący **Profil CLI** albo wybierz **Własne API** i podaj nazwę dostawcy, adres bazowy, klucz oraz model. Usługa musi obsługiwać Responses API.
3. Kliknij **Zapisz i użyj**, otwórz folder projektu i opisz pierwsze zadanie.

> Instalator nie ma podpisu cyfrowego. Windows może wyświetlić ostrzeżenie. Przy ręcznym pobieraniu porównaj sumę SHA-256 pliku z wartością podaną w tym samym wydaniu na GitHubie.

## Praca z rozmową

- **Ctrl + K** otwiera historię. Wyszukaj rozmowę po tytule lub identyfikatorze.
- **Ctrl + F** wyszukuje tekst i nazwy załączników. Kliknij **Wczytaj starsze**, aby rozszerzyć wyszukiwanie bez utraty wybranego wyniku.
- **Ctrl + Q** otwiera kolejkę, w której możesz zmienić kolejność zadań lub wstrzymać ich wykonywanie.
- Gdy czytasz wcześniejsze wiadomości, przycisk **Nowa treść** pozwala przejść do dalszej części odpowiedzi. Wczytaną część rozmowy możesz zapisać w pliku Markdown.

## Aktualizacje i dane

Kliknij numer wersji w Lunecie lub otwórz **Ustawienia → Aktualizacje i zmiany**. Jeśli korzystasz z wersji 2.1.0, zakończ zadania, zamknij aplikację i zainstaluj nowe wydanie z pobranego pliku. Po aktualizacji wznów kolejkę ręcznie.

Wybrany dostawca przetwarza wiadomości i załączniki oraz może naliczać opłaty. Luneta szyfruje ręcznie wpisane klucze na Twoim koncie Windows. Szyfrowanie Lunety nie obejmuje historii CLI ani plików Markdown zapisanych na dysku.
