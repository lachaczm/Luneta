# Luneta 2.7.0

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
- Click the icon next to the queue or press **Ctrl + Shift + K** to open the **Work center**. Find an open tab by title, project path or conversation ID. Filters count tabs with running tasks, pending decisions, errors, drafts or queued tasks. Use the arrow keys and press Enter to switch tabs without sending a draft.
- **Ctrl + F** finds text and attachment names. Click **Load older** to search more messages without losing the selected result.
- **Ctrl + Q** opens the queue. Reorder tasks or pause execution.
- **New content** jumps to the rest of an answer when you’re reading earlier messages. Export loaded messages as Markdown. If the conversation is incomplete, load more or confirm a partial export.

## Photos and files from your phone

Luneta 2.7.0 for Windows accepts photos from the gallery or camera and files from Luneta Android 1.2.0. Attachments require Luneta 2.6.0 or later on the PC and 1.1.0 or later on the phone. You can still send text with Luneta 2.5.0 on the PC or 1.0.0 on the phone.

- PNG, JPEG and WebP images: up to 10 MiB. Other files of any format: up to 20 MiB. A message accepts up to 6 materials and 32 MiB total, together with a task description. Images require an image-capable model.
- The phone previews selected materials locally; the PC conversation shows their names and kinds. Luneta never automatically opens or executes uploaded files.
- Encrypted chunks allow the client to resume from the confirmed offset after a disconnect or host restart, for 24 hours from the start. Check the status of an uncertain task delivery; it is never automatically resent.
- Pending materials are encrypted under your Windows account. Sending a task creates an ordinary project file at `.luneta/attachments/<id>/<name>` in the correct project. That copy remains with the task, and the model provider receives the attachments with your request.
- Changing projects or conversations never retargets an existing transfer. Removing project access blocks further operations; revoking a phone removes its staged materials.

## Luneta Android 1.2.0

A phone running Android 8 or later connects over the internet to your powered-on computer. Luneta and your own Codex CLI run tasks on the PC. Text requires Windows 2.5.0 or later; photos and files require Windows 2.6.0 or later.

1. Download and install the signed [Luneta-Android-1.2.0.apk](https://github.com/lachaczm/Luneta/releases/download/v2.7.0/Luneta-Android-1.2.0.apk). Android may ask you to allow installation from your browser. To keep your data and pairing, install the update without uninstalling the previous version.
2. On the PC open Settings → Remote access, select projects and enable the connection. Choose Add phone.
3. Choose a language on Android, scan the QR code or paste the pairing code. Confirm the device in Luneta on the PC within five minutes.
4. Allow notifications to receive task completion and approval alerts. Chat also works if you deny notification permission.
5. In a conversation, choose **Add attachment**, then the gallery, camera or files. Tap an attachment to preview it; the cross removes it from the draft. Add a task description and send. Progress, cancellation and resume stay with the selected conversation. Text and attachments remain until delivery is confirmed. The [full Android guide](../android/README.md) also covers errors, limits and checking uncertain delivery.

**Search in chat.** Tap the magnifying glass to search loaded messages and attachment names. Use the arrows to move between matching messages, starting at the newest one. Close search to return to your draft with the same model and reasoning level. Tap the down arrow below the conversation to jump to the latest reply. The sliders next to the message field open the model settings.

Android supports chat, history, shared projects, models and reasoning effort, steering, stopping and approvals. Phone drafts are separate from PC drafts. If delivery is unconfirmed after a connection loss, check its status; the app does not automatically send it again.

The PC and Luneta must remain running and online. Switching CLI profiles on the PC suspends phone access to the previous profile. Revoke a phone in Remote access settings. Chat content is encrypted between the phone and PC; provider keys stay on the PC. The relay handles connections and notification tokens. Android 1.2 does not include the queue or agent map.

## Updates and data

Click the version number or open **Settings → Updates and changes**. On 2.1.0, finish your tasks, close the app and install the downloaded release manually. After updating, resume the queue manually.

Version 2.4.0 requires the full EXE. For subsequent updates Luneta reuses a cached installer (about 360 MB on disk) and downloads only missing parts. If this is unavailable, you can download the full installer. Installed copies download changes up to 20 MB in the background. You can disable this. Larger updates and full installers require a click. Luneta checks the OTA manifest signature and the final SHA-256 checksum. **Restart and update**.

Your provider processes messages and attachments and may charge fees. Luneta encrypts manually entered keys under your Windows account. CLI history and exported Markdown files are outside Luneta’s encryption.
