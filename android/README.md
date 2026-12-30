# Luneta Android 1.2.0

**Polski** · English · Русский

## Polski

**Wyszukiwanie w czacie.** Dotknij lupy, aby przeszukać wczytane wiadomości i nazwy załączników. Strzałki przełączają pasujące wiadomości, zaczynając od najnowszej. Zamknij wyszukiwanie, aby wrócić do szkicu z zachowanym modelem i poziomem rozumowania. Strzałka w dół pod rozmową przenosi do najnowszej odpowiedzi. Ustawienia modelu otworzysz ikoną suwaków obok pola wiadomości.

Wymagania: Android 8 lub nowszy, połączona Luneta na komputerze i własny Codex CLI. Zdjęcia i pliki wymagają **Windows 2.6.0 lub nowszego**. Z Windows 2.5.0 nadal działa czat tekstowy. Aktualizację APK instaluje użytkownik; zachowaj aplikację i jej dane podczas aktualizacji z 1.0.0 lub 1.1.0.

1. Zainstaluj podpisany [Luneta-Android-1.2.0.apk](https://github.com/lachaczm/Luneta/releases/download/v2.7.0/Luneta-Android-1.2.0.apk). Przy pierwszej instalacji Android może poprosić o zgodę na instalowanie z używanej przeglądarki lub menedżera plików.
2. Na komputerze otwórz **Ustawienia → Dostęp zdalny**, udostępnij wybrane projekty, włącz połączenie i wybierz **Dodaj telefon**. W telefonie zeskanuj QR lub wklej kod. Potwierdź telefon na komputerze w ciągu pięciu minut. Dotychczasowe parowanie pozostaje po aktualizacji.
3. Otwórz właściwą rozmowę i wybierz **Dodaj materiał → Zdjęcia z galerii / Zrób zdjęcie / Wybierz pliki**. Aparat wymaga uprawnienia; odmowa pozostawia możliwość używania galerii i plików. Wybór systemowy można anulować.
4. Dotknij miniatury lub nazwy, aby obejrzeć zdjęcie lub dane pliku. Krzyżyk usuwa pojedynczy materiał ze szkicu. Dodaj opis zadania i wyślij wiadomość. Materiały trafią razem z tekstem do wybranej rozmowy.

Do wiadomości dołączysz maksymalnie **6 materiałów / 32 MiB**. Zdjęcia PNG, JPEG i WebP: do **10 MiB**; pozostałe pliki: do **20 MiB**. Galeria przekształca inne obsługiwane przez Androida formaty zdjęć do JPEG. Obrazy wymagają modelu z obsługą obrazu. Wskazówki dla trwającego zadania są tekstowe; przycisk **Wyślij tylko tekst** pozostawia materiały w szkicu.

Postęp pokazuje dane potwierdzone przez komputer. **Anuluj przesyłanie** zatrzymuje wysyłkę materiałów i zachowuje szkic. Wyjście w tło lub rozłączenie wstrzymuje transfer; po powrocie wybierz **Wznów przesyłanie**. Możesz też anulować wstrzymany transfer bez połączenia. Tymczasowe dane na PC wygasają po 24 godzinach; aplikacja potrafi rozpocząć wygasły upload ponownie.

Tekst i prywatne, szyfrowane kopie materiałów pozostają w telefonie do potwierdzenia wysyłki zadania. Jeśli potwierdzenie zaginie, wybierz **Sprawdź status**. Gdy komputer potwierdzi brak żądania, możesz użyć **Ponów tę samą wysyłkę** — zachowuje ona ten sam identyfikator. Przy niepewnym wykonaniu aplikacja zachowuje materiały i nie uruchamia automatycznie nowego zadania. Zmiana rozmowy podczas transferu nie zmienia jego celu.

Przy starszej Lunecie na PC zobaczysz wymaganie aktualizacji komputera. Możesz wysłać sam tekst; zapisane materiały pozostaną w szkicu. Lokalny podgląd pliku pokazuje nazwę, typ i rozmiar; zawartość dokumentu przegląda się w jego aplikacji źródłowej. Po wysłaniu kopie materiałów stają się plikami projektu `.luneta/attachments/` na PC.

## English

**Search in chat.** Tap the magnifying glass to search loaded messages and attachment names. Use the arrows to move between matching messages, starting at the newest one. Close search to return to your draft with the same model and reasoning level. Tap the down arrow below the conversation to jump to the latest reply. The sliders next to the message field open the model settings.

Requires Android 8 or later, a connected Luneta computer and your own Codex CLI. Photos and files require **Windows 2.6.0 or later**. Text chat remains available with Windows 2.5.0. Install the APK update yourself, keeping the existing app and its data when updating from 1.0.0 or 1.1.0.

1. Install the signed [Luneta-Android-1.2.0.apk](https://github.com/lachaczm/Luneta/releases/download/v2.7.0/Luneta-Android-1.2.0.apk). Android may ask you to allow installation from your browser or file manager.
2. On the PC, open **Settings → Remote access**, share your selected projects, enable the connection and choose **Add phone**. Scan the QR code or paste the code on the phone. Confirm the phone on the PC within five minutes. Existing pairing survives the update.
3. Open the intended conversation and choose **Add attachment → Photos from gallery / Take a photo / Choose files**. The camera needs permission; denying it leaves the gallery and file picker available. You can cancel either system picker.
4. Tap a thumbnail or name to preview the photo or file details. Use the cross to remove one attachment. Add a task description and send the message. Text and attachments go together to the selected conversation.

A message accepts up to **6 attachments / 32 MiB**. PNG, JPEG and WebP photos: up to **10 MiB**; other files: up to **20 MiB**. Other gallery photo formats supported by Android are converted to JPEG. Images require an image-capable model. Steering an active task accepts text; **Send text only** keeps attachments in the draft.

Progress reflects bytes acknowledged by the PC. **Cancel upload** stops the transfer and keeps your draft. Backgrounding the app or losing the connection pauses it; choose **Resume upload** after returning. A paused transfer can also be cancelled offline. PC staging expires after 24 hours; expired uploads can be started again.

The phone retains the text and private encrypted attachment copies until task delivery is confirmed. If acknowledgement is lost, choose **Check status**. When the PC confirms it has not received the request, **Retry the same send** reuses the original identifier. An uncertain result keeps the draft and never automatically creates a new task. Switching conversations does not retarget a transfer.

An older PC shows an update requirement. Text can still be sent on its own while attachments remain in the draft. File previews show name, type and size; view document contents in the source app. Sent copies become project files under `.luneta/attachments/` on the PC.

## Русский

**Поиск в чате.** Нажмите на лупу, чтобы искать в загруженных сообщениях и названиях вложений. Стрелки переключают найденные сообщения, начиная с последнего. Закройте поиск, чтобы вернуться к черновику с выбранной моделью и уровнем рассуждения. Стрелка вниз под беседой ведёт к последнему ответу. Значок с ползунками рядом с полем ввода открывает настройки модели.

Требуются Android 8 или новее, подключённый компьютер с Luneta и ваш Codex CLI. Для фото и файлов нужна **Windows 2.6.0 или новее**. С Windows 2.5.0 текстовый чат продолжает работать. Обновление APK пользователь устанавливает сам, сохраняя приложение и его данные при переходе с 1.0.0 или 1.1.0.

1. Установите подписанный [Luneta-Android-1.2.0.apk](https://github.com/lachaczm/Luneta/releases/download/v2.7.0/Luneta-Android-1.2.0.apk). Android может запросить разрешение на установку из браузера или файлового менеджера.
2. На ПК откройте **Настройки → Удалённый доступ**, разрешите выбранные проекты, включите подключение и нажмите **Добавить телефон**. Отсканируйте QR-код или вставьте код в телефоне. Подтвердите устройство на ПК в течение пяти минут. Существующее сопряжение сохраняется после обновления.
3. Откройте нужный разговор и выберите **Добавить вложение → Фото из галереи / Сделать фото / Выбрать файлы**. Для камеры нужно разрешение; после отказа галерея и файлы остаются доступны. Системный выбор можно отменить.
4. Нажмите на миниатюру или название для просмотра фото или сведений о файле. Крестик удаляет одно вложение из черновика. Добавьте описание задачи и отправьте сообщение. Текст и материалы попадут вместе в выбранный разговор.

До **6 вложений / 32 МиБ** на сообщение. Фото PNG, JPEG и WebP: до **10 МиБ**; другие файлы: до **20 МиБ**. Другие форматы фото галереи, поддерживаемые Android, преобразуются в JPEG. Для изображений нужна модель с их поддержкой. Указания выполняемой задаче принимают текст; **Отправить только текст** оставляет материалы в черновике.

Прогресс показывает байты, подтверждённые компьютером. **Отменить передачу** останавливает её и сохраняет черновик. Уход в фон или разрыв связи приостанавливает передачу; после возвращения нажмите **Продолжить передачу**. Приостановленную передачу можно отменить без подключения. Временные данные на ПК истекают через 24 часа; приложение может начать истёкшую загрузку заново.

Текст и личные зашифрованные копии материалов остаются в телефоне до подтверждения отправки задачи. Если ответ потерян, нажмите **Проверить статус**. Когда ПК подтвердит отсутствие запроса, **Повторить ту же отправку** использует прежний идентификатор. При неопределённом результате черновик сохраняется, новая задача автоматически не запускается. Смена разговора не меняет цель передачи.

При старой версии ПК появится требование обновления. Текст можно отправить отдельно, сохранив материалы в черновике. Просмотр файла показывает название, тип и размер; содержимое документа можно открыть в исходном приложении. Отправленные копии становятся файлами проекта `.luneta/attachments/` на ПК.

## Build and verification

Application ID: `io.github.lachaczm.luneta.android`; version: `1.2.0`; versionCode: `3`; minSdk: `26`; targetSdk: `36`.

Release certificate SHA-256: `e5f33a6f81f7e26f57db24df20f9e1c3f806789c613acab7adecfd6f9e27b982`.

Use the existing private signing and Firebase configuration. Build with Gradle tasks `:app:assembleRelease :app:testDebugUnitTest :app:lintDebug`; verify and collect with `node scripts/android-release.mjs` from the repository root. The release verifier checks package/version, the expected certificate, APK v2 signing, absence of the debug flag, and Firebase resources. Do not put signing secrets in the repository.

Instrumented transport tests: run `MaterialJourneyTest#prepareAndPauseForProcessRestart`, force-stop the test app, then run `MaterialJourneyTest#resumeAfterProcessRestartAndExerciseFailures`. Run `MaterialPickerUiTest` separately with a fresh test profile. These use `qa/android-host.mts`, its local relay and synthetic CLI. `RemoteJourneyTest` covers the existing text chat. `ChatUiTest` checks search, incoming messages, model settings, draft retention and navigation to the latest reply. Run the complete sequence with `node qa/android-journeys.mjs` from the repository root on the isolated QA emulator. Use a headless emulator and isolated test ports; the normal desktop installation is not needed.
