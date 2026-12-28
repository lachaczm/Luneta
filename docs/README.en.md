# Luneta 2.4.0

[Polski](../README.md) · **English** · [Русский](README.ru.md)

A desktop interface for Codex CLI on **Windows 11 x64** in Polish, English and Russian. Open several projects, resume conversations, queue tasks and follow agents in one window.

**[Download installer or ZIP](https://lachaczm.github.io/Luneta/en/#pobierz)** · [User guide](https://lachaczm.github.io/Luneta/en/instrukcja.html) · [Change history](https://lachaczm.github.io/Luneta/en/#zmiany) · [Release and SHA-256 checksums](https://github.com/lachaczm/Luneta/releases/latest)

![Chat and agent map for a sample observation catalog](assets/en/agents.png)

## First launch

1. Run the **EXE installer** or extract the entire **ZIP** and open `Luneta-win32-x64\Luneta.exe`. Both include Codex CLI and share data on the same Windows account.
2. Choose **English**. Clear **Remember my choice** to choose again next time. You can change the language in **Settings → Appearance** without restarting. This does not change the model’s instructions.
3. Select a **CLI profile** or choose **Custom API** and enter the provider name, URL, API key and model. Your provider must support the Responses API.
4. Click **Save and use**, open a project folder and describe your first task.

> The installer is unsigned. Windows may display a warning. Verify the SHA-256 checksum against the same release on GitHub before running a manual download.

## Conversations

- **Ctrl + K** searches history by conversation title or ID.
- **Ctrl + F** finds text and attachment names. Click **Load older** to search more messages without losing the selected result.
- **Ctrl + Q** opens the queue. Reorder tasks or pause execution.
- **New content** jumps to the rest of an answer when you’re reading earlier messages. Export loaded messages as Markdown. If the conversation is incomplete, load more or confirm a partial export.

## Updates and data

Click the version number or open **Settings → Updates and changes**. On 2.1.0, finish your tasks, close the app and install the downloaded release manually. After updating, resume the queue manually.

Version 2.4.0 requires the full EXE. For subsequent updates Luneta reuses a cached installer (about 360 MB on disk) and downloads only missing parts. If this is unavailable, you can download the full installer. Installed copies download changes up to 20 MB in the background. You can disable this. Larger updates and full installers require a click. Luneta checks the OTA manifest signature and the final SHA-256 checksum. **Restart and update**.

Your provider processes messages and attachments and may charge fees. Luneta encrypts manually entered keys under your Windows account. CLI history and exported Markdown files are outside Luneta’s encryption.
