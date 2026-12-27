# Luneta 2.1.0 · Universal Edition

**27 grudnia 2026 r.** · Windows 11 x64 · Zmiany względem wersji 2.0

## Instalacja na innym komputerze

- Instalator **Luneta-2.1-Setup.exe** dodaje aplikację dla bieżącego użytkownika i skróty **Luneta Universal** na pulpicie i w menu Start. Deinstalacja zachowuje dane użytkownika.
- Wersję **Luneta-2.1-Portable.zip** można rozpakować w całości i uruchomić bez instalacji. Obie wersje zawierają Electron i Codex CLI. Odbiorca konfiguruje własne połączenie przy pierwszym uruchomieniu.
- Dane Lunety 2.1 trafiają do `%APPDATA%\Luneta-2.1`. Wydanie ma własną konfigurację i może działać obok wcześniejszej wersji.

## Dostawcy i profile

- Kreator **Własne API** umożliwia wpisanie nazwy dostawcy, adresu bazowego, klucza i identyfikatora modelu. Usługa musi obsługiwać Responses API.
- Modele można pobrać od dostawcy albo wpisać ręcznie. Test połączenia wysyła krótką wiadomość po odrębnym potwierdzeniu możliwej opłaty.
- Kreator **Profil CLI** wykrywa istniejące konfiguracje Codex CLI i opcjonalnego launchera Xingchi na komputerze użytkownika. Wybrany profil korzysta z własnego logowania i historii CLI.
- Kliknięcie nazwy dostawcy w lewym dolnym rogu otwiera **Ustawienia → Dostawcy i profile**. Można zapisać do 50 profili, edytować je, przełączać między zadaniami i usuwać po potwierdzeniu.
- Aktywny dostawca jest widoczny na pasku bocznym. Podpisy w ustawieniach, na mapie agentów i w animacjach dostosowują się do wybranego modelu. Dostępność Ultra, Persistent, obsługi obrazów i pracy agentów zależy od modelu i konfiguracji CLI.

## Rozdzielenie danych

- Lista profili i ręcznie wprowadzone klucze są szyfrowane na koncie Windows. Formularz edycji nie wyświetla poprzedniego klucza. Zmiana adresu czyści wpisany klucz. Dla innego adresu Luneta wymaga nowego klucza i tworzy osobny profil.
- Każdy profil ma własne ustawienia, karty, szkice i kolejkę. Przy wyłączonym zapisie szkiców Luneta chroni niezapisane dane, blokując przełączenie do czasu ich uporządkowania lub włączenia zapisu. Po przywróceniu profilu kolejkę trzeba wznowić ręcznie.
- Usunięcie profilu pozostawia katalog sesji na dysku. Historia istniejącego profilu CLI pozostaje dostępna w CLI. Szczegóły opisano w [instrukcji](Instrukcja.html).
