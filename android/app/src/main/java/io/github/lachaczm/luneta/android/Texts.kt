package io.github.lachaczm.luneta.android

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

object Texts {
    var language by mutableStateOf("pl")
    private val entries =
        mapOf(
            "subtitle" to
                listOf(
                    "Twój Codex. Twój komputer. Z dowolnego miejsca.",
                    "Your Codex. Your computer. From anywhere.",
                    "Ваш Codex. Ваш компьютер. Из любой точки.",
                ),
            "scan" to listOf("Zeskanuj kod QR", "Scan QR code", "Сканировать QR-код"),
            "paste" to
                listOf(
                    "Wklej dane parowania",
                    "Paste pairing details",
                    "Вставить данные сопряжения",
                ),
            "pair_help" to
                listOf(
                    "Na komputerze otwórz Ustawienia → Dostęp zdalny w Lunecie. Udostępnij projekt i pokaż kod QR.",
                    "In Luneta on your computer, open Settings → Remote access. Share a project and show the QR code.",
                    "В Luneta на компьютере откройте Настройки → Удалённый доступ. Выберите проект и покажите QR-код.",
                ),
            "confirm" to
                listOf(
                    "Potwierdź urządzenie w Lunecie na komputerze.",
                    "Confirm this device in Luneta on your computer.",
                    "Подтвердите устройство в Luneta на компьютере.",
                ),
            "connect" to listOf("Połącz ponownie", "Reconnect", "Подключиться снова"),
            "connecting" to listOf("Łączenie…", "Connecting…", "Подключение…"),
            "connected" to
                listOf(
                    "Połączono · szyfrowanie E2E",
                    "Connected · E2E encrypted",
                    "Подключено · сквозное шифрование",
                ),
            "offline" to
                listOf(
                    "Komputer jest niedostępny",
                    "Computer is unavailable",
                    "Компьютер недоступен",
                ),
            "projects" to
                listOf("Projekty i rozmowy", "Projects and conversations", "Проекты и разговоры"),
            "no_projects" to
                listOf(
                    "Udostępnij projekt na komputerze. Sprawdź też aktywny profil Lunety.",
                    "Share a project on your computer. Also check the active Luneta profile.",
                    "Предоставьте доступ к проекту на компьютере. Проверьте активный профиль Luneta.",
                ),
            "history" to listOf("Historia", "History", "История"),
            "new" to listOf("Nowa rozmowa", "New conversation", "Новый разговор"),
            "tabs" to listOf("Otwarte rozmowy", "Open conversations", "Открытые разговоры"),
            "search" to listOf("Szukaj w historii", "Search history", "Поиск в истории"),
            "chat_search" to listOf("Szukaj w rozmowie", "Search conversation", "Поиск в чате"),
            "loaded_only" to listOf("Przeszukujesz tylko wczytane wiadomości", "Searching loaded messages only", "Поиск только по загруженным сообщениям"),
            "no_matches" to listOf("Brak wyników", "No matches", "Нет совпадений"),
            "previous_match" to listOf("Poprzedni wynik", "Previous match", "Предыдущее совпадение"),
            "next_match" to listOf("Następny wynik", "Next match", "Следующее совпадение"),
            "latest" to listOf("Na koniec rozmowy", "Jump to latest", "К последнему сообщению"),
            "new_content" to listOf("Nowa treść", "New content", "Новые сообщения"),
            "options" to listOf("Model i rozumowanie", "Model and reasoning", "Модель и рассуждение"),
            "working" to listOf("W toku", "Working", "В работе"),
            "more_options" to listOf("Więcej opcji", "More options", "Другие параметры"),
            "more" to listOf("Wczytaj więcej", "Load more", "Загрузить ещё"),
            "older" to listOf("Starsze wiadomości", "Older messages", "Предыдущие сообщения"),
            "empty" to
                listOf(
                    "Napisz, nad czym chcesz pracować.",
                    "Describe what you want to work on.",
                    "Напишите, над чем хотите работать.",
                ),
            "message" to listOf("Wiadomość do Codexa", "Message Codex", "Сообщение Codex"),
            "hint" to
                listOf(
                    "Wskazówka do trwającego zadania",
                    "Guidance for the running task",
                    "Указание для текущей задачи",
                ),
            "send" to listOf("Wyślij", "Send", "Отправить"),
            "add_material" to listOf("Dodaj materiał", "Add attachment", "Добавить вложение"),
            "gallery" to listOf("Zdjęcia z galerii", "Photos from gallery", "Фото из галереи"),
            "camera" to listOf("Zrób zdjęcie", "Take a photo", "Сделать фото"),
            "files" to listOf("Wybierz pliki", "Choose files", "Выбрать файлы"),
            "preview" to listOf("Podgląd materiału", "Preview attachment", "Просмотр вложения"),
            "close" to listOf("Zamknij", "Close", "Закрыть"),
            "preview_unavailable" to listOf("Podgląd zdjęcia jest niedostępny", "Photo preview is unavailable", "Предпросмотр фото недоступен"),
            "remove_material" to listOf("Usuń materiał", "Remove attachment", "Удалить вложение"),
            "material_missing_short" to listOf("Brak lokalnej kopii", "Local copy is missing", "Нет локальной копии"),
            "material_importing" to listOf("Zapisywanie materiałów…", "Saving attachments…", "Сохранение вложений…"),
            "material_uploading" to listOf("Przesyłanie materiałów na komputer…", "Uploading attachments to your computer…", "Передача вложений на компьютер…"),
            "material_paused" to listOf("Przesyłanie wstrzymane. Szkic i materiały są zapisane.", "Upload paused. Your draft and attachments are saved.", "Передача приостановлена. Черновик и вложения сохранены."),
            "material_cancelling" to listOf("Anulowanie przesyłania. Połącz się, aby dokończyć. Szkic jest zapisany.", "Cancelling upload. Reconnect to finish. Your draft is saved.", "Отмена передачи. Подключитесь для завершения. Черновик сохранён."),
            "resume_upload" to listOf("Wznów przesyłanie", "Resume upload", "Продолжить передачу"),
            "retry_same_send" to listOf("Ponów tę samą wysyłkę", "Retry the same send", "Повторить эту отправку"),
            "cancel_upload" to listOf("Anuluj przesyłanie", "Cancel upload", "Отменить передачу"),
            "send_text_only" to listOf("Wyślij tylko tekst", "Send text only", "Отправить только текст"),
            "MATERIAL_UPDATE" to listOf("Zdjęcia i pliki wymagają Lunety 2.6 lub nowszej na komputerze. Czat tekstowy działa.", "Photos and files require Luneta 2.6 or later on your computer. Text chat is available.", "Для фото и файлов нужна Luneta 2.6 или новее на компьютере. Текстовый чат доступен."),
            "MATERIAL_COUNT" to listOf("Do jednej wiadomości możesz dodać najwyżej 6 materiałów. Pozostałe zachowano.", "You can attach up to 6 items to a message. Existing attachments are saved.", "К сообщению можно добавить до 6 вложений. Остальные сохранены."),
            "MATERIAL_SIZE" to listOf("Materiał jest za duży. Limit zdjęcia to 10 MiB, a innego pliku 20 MiB.", "This attachment is too large. Photos can be up to 10 MiB and other files up to 20 MiB.", "Вложение слишком большое. Лимит фото — 10 МиБ, другого файла — 20 МиБ."),
            "MATERIAL_TOTAL" to listOf("Materiały jednej wiadomości mogą zajmować łącznie do 32 MiB.", "Attachments in one message can total up to 32 MiB.", "Общий размер вложений сообщения не должен превышать 32 МиБ."),
            "MATERIAL_EMPTY" to listOf("Wybrany plik jest pusty. Wybierz inny materiał.", "The selected file is empty. Choose another attachment.", "Выбранный файл пуст. Выберите другое вложение."),
            "MATERIAL_TYPE" to listOf("Nie można przygotować tego zdjęcia. Wybierz PNG, JPEG lub WebP.", "This photo could not be prepared. Choose PNG, JPEG or WebP.", "Не удалось подготовить фото. Выберите PNG, JPEG или WebP."),
            "MATERIAL_READ" to listOf("Nie można odczytać materiału. Sprawdź plik i wybierz go ponownie. Zapisane materiały zachowano.", "This attachment could not be read. Check the file and select it again. Saved attachments are preserved.", "Не удалось прочитать вложение. Проверьте файл и выберите его снова. Сохранённые вложения не потеряны."),
            "MATERIAL_MISSING" to listOf("Brakuje lokalnej kopii materiału. Szkic zachowano. Usuń ten materiał i wybierz go ponownie.", "A local attachment copy is missing. Your draft is saved. Remove that attachment and select it again.", "Локальная копия вложения отсутствует. Черновик сохранён. Удалите вложение и выберите его снова."),
            "MATERIAL_PICKER" to listOf("Nie można otworzyć wyboru materiałów lub aparatu. Sprawdź, czy odpowiednia aplikacja jest dostępna.", "The picker or camera could not be opened. Check that a suitable app is available.", "Не удалось открыть выбор файлов или камеру. Проверьте наличие подходящего приложения."),
            "CAMERA_DENIED" to listOf("Aparat wymaga uprawnienia. Możesz nadal wybrać zdjęcie z galerii lub plik.", "Camera permission is required. You can still choose a gallery photo or file.", "Для камеры нужно разрешение. Можно выбрать фото из галереи или файл."),
            "MATERIAL_REPLY" to listOf("Komputer zwrócił nieprawidłowe potwierdzenie materiału. Szkic zachowano; połącz się ponownie.", "The computer returned an invalid attachment receipt. Your draft is saved; reconnect.", "Компьютер вернул неверное подтверждение вложения. Черновик сохранён; подключитесь снова."),
            "MATERIAL_STEER" to listOf("Wskazówka do trwającego zadania może zawierać tylko tekst. Materiały zachowano na kolejną wiadomość.", "Guidance for a running task supports text only. Attachments are saved for the next message.", "Указание для текущей задачи может содержать только текст. Вложения сохранены для следующего сообщения."),
            "MATERIAL_CANCELLED" to listOf("Przesyłanie anulowano. Tekst i materiały pozostają w szkicu.", "Upload cancelled. Text and attachments remain in your draft.", "Передача отменена. Текст и вложения остаются в черновике."),
            "INCOMPATIBLE" to listOf("Wybrany model lub komputer nie obsługuje tych materiałów. Wybierz model obsługujący obrazy. Szkic zachowano.", "The selected model or computer does not support these attachments. Choose a model with image support. Your draft is saved.", "Выбранная модель или компьютер не поддерживает эти вложения. Выберите модель с поддержкой изображений. Черновик сохранён."),
            "steer" to listOf("Wyślij wskazówkę", "Send guidance", "Отправить указание"),
            "stop" to listOf("Zatrzymaj zadanie", "Stop task", "Остановить задачу"),
            "model" to listOf("Model", "Model", "Модель"),
            "effort" to listOf("Rozumowanie", "Reasoning", "Рассуждение"),
            "approve" to listOf("Zezwól", "Allow", "Разрешить"),
            "deny" to listOf("Odrzuć", "Deny", "Отклонить"),
            "answers" to listOf("Wyślij odpowiedzi", "Submit answers", "Отправить ответы"),
            "answer" to listOf("Twoja odpowiedź", "Your answer", "Ваш ответ"),
            "decision" to
                listOf("Codex czeka na decyzję", "Codex needs a decision", "Codex ожидает решения"),
            "copy" to listOf("Kopiuj", "Copy", "Копировать"),
            "copied" to listOf("Skopiowano", "Copied", "Скопировано"),
            "back" to listOf("Wróć", "Back", "Назад"),
            "cancel" to listOf("Anuluj", "Cancel", "Отмена"),
            "add" to listOf("Dodaj komputer", "Add computer", "Добавить компьютер"),
            "forget" to
                listOf("Zapomnij ten komputer", "Forget this computer", "Забыть этот компьютер"),
            "forget_help" to
                listOf(
                    "Usunąć parowanie z telefonu? Dostęp możesz również odwołać w Lunecie na komputerze.",
                    "Remove pairing from this phone? You can also revoke access in Luneta on your computer.",
                    "Удалить сопряжение с телефона? Доступ также можно отозвать в Luneta на компьютере.",
                ),
            "language" to listOf("Język", "Language", "Язык"),
            "notifications" to
                listOf("Włącz powiadomienia", "Enable notifications", "Включить уведомления"),
            "notification_help" to
                listOf(
                    "Powiadomienia informują o odpowiedzi i prośbie o decyzję bez ujawniania treści rozmowy.",
                    "Notifications announce completed tasks and decisions without revealing conversation content.",
                    "Уведомления сообщают о завершении задач и запросах решения без содержания разговора.",
                ),
            "uncertain" to
                listOf(
                    "Brak potwierdzenia wysłania. Sprawdź rozmowę i stan próby przed ponowieniem.",
                    "Delivery is unconfirmed. Check the conversation and request status before trying again.",
                    "Доставка не подтверждена. Проверьте разговор и состояние попытки перед повтором.",
                ),
            "check" to
                listOf("Sprawdź stan próby", "Check request status", "Проверить состояние попытки"),
            "clear_attempt" to
                listOf(
                    "Odblokuj po sprawdzeniu",
                    "Unlock after checking",
                    "Разблокировать после проверки",
                ),
            "clear_attempt_help" to
                listOf(
                    "Ta czynność niczego nie wysyła. Przed nową próbą upewnij się, że Codex nie przyjął poprzedniej wiadomości.",
                    "This sends nothing. Before sending again, make sure Codex did not accept the previous message.",
                    "Это действие ничего не отправляет. Перед повтором убедитесь, что Codex не принял предыдущее сообщение.",
                ),
            "details" to listOf("Szczegóły zadania", "Task details", "Сведения о задаче"),
            "SENT" to listOf("Wysłano", "Sent", "Отправлено"),
            "SENDING" to listOf("Wysyłanie…", "Sending…", "Отправка…"),
            "PAIRING" to
                listOf(
                    "Nieprawidłowy lub wygasły kod parowania.",
                    "Invalid or expired pairing code.",
                    "Неверный или просроченный код сопряжения.",
                ),
            "PAIRING_EXPIRED" to
                listOf(
                    "Kod wygasł. Pokaż nowy kod na komputerze.",
                    "The code expired. Generate a new code on your computer.",
                    "Срок кода истёк. Создайте новый код на компьютере.",
                ),
            "CRYPTO" to
                listOf(
                    "Nie można potwierdzić połączenia. Sparuj urządzenie ponownie.",
                    "Cannot verify the connection. Pair this device again.",
                    "Не удалось подтвердить соединение. Выполните сопряжение снова.",
                ),
            "REVOKED" to
                listOf(
                    "Dostęp odwołano. Sparuj telefon ponownie na komputerze.",
                    "Access was revoked. Pair your phone again on your computer.",
                    "Доступ отозван. Повторите сопряжение на компьютере.",
                ),
            "STORAGE" to
                listOf(
                    "Nie można odczytać zaszyfrowanego zapisu. Zachowano oryginalne dane.",
                    "Encrypted storage could not be read. Original data was preserved.",
                    "Не удалось прочитать зашифрованное хранилище. Исходные данные сохранены.",
                ),
            "OFFLINE" to
                listOf(
                    "Sprawdź, czy komputer i Luneta są włączone oraz mają dostęp do internetu.",
                    "Check that your computer and Luneta are running and online.",
                    "Убедитесь, что компьютер и Luneta включены и подключены к интернету.",
                ),
            "FORBIDDEN" to
                listOf(
                    "Projekt nie jest udostępniony temu urządzeniu.",
                    "This project is not shared with this device.",
                    "Этот проект недоступен устройству.",
                ),
            "NOT_PAIRED" to
                listOf(
                    "Potwierdź parowanie na komputerze.",
                    "Confirm pairing on your computer.",
                    "Подтвердите сопряжение на компьютере.",
                ),
            "STALE" to
                listOf(
                    "Stan zadania się zmienił. Odśwież rozmowę.",
                    "The task changed. Refresh the conversation.",
                    "Состояние задачи изменилось. Обновите разговор.",
                ),
            "UNCERTAIN" to
                listOf(
                    "Wynik poprzedniej próby jest niepewny. Sprawdź rozmowę.",
                    "The previous request has an uncertain outcome. Check the conversation.",
                    "Результат предыдущей попытки неизвестен. Проверьте разговор.",
                ),
            "BUSY" to
                listOf(
                    "Inne zadanie już trwa. Wybierz aktywną rozmowę albo poczekaj.",
                    "Another task is running. Select its conversation or wait.",
                    "Уже выполняется другая задача. Выберите её разговор или подождите.",
                ),
            "NOT_RECEIVED" to
                listOf(
                    "Komputer nie ma zapisu tej próby. Sprawdź rozmowę przed nową wysyłką.",
                    "The computer has no record of this request. Check the conversation before sending again.",
                    "На компьютере нет записи этой попытки. Проверьте разговор перед повторной отправкой.",
                ),
            "BAD_REQUEST" to
                listOf(
                    "Nie można wykonać operacji. Odśwież widok i sprawdź model.",
                    "Cannot complete this action. Refresh and check the model.",
                    "Не удалось выполнить действие. Обновите экран и проверьте модель.",
                ),
            "ERROR" to
                listOf(
                    "Nie można wykonać operacji. Spróbuj odświeżyć widok.",
                    "Cannot complete this action. Try refreshing.",
                    "Не удалось выполнить действие. Попробуйте обновить экран.",
                ),
        )

    fun get(key: String): String =
        entries[key]?.get(
            when (language) {
                "en" -> 1
                "ru" -> 2
                else -> 0
            }
        )
            ?: entries["ERROR"]!![
                when (language) {
                    "en" -> 1
                    "ru" -> 2
                    else -> 0
                }]
}

fun t(key: String) = Texts.get(key)
