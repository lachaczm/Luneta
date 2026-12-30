# Luneta Remote protocol 1

The authoritative application types are in `src/remote-protocol.ts`. Production uses TLS WebSockets; never expose Codex app-server. Maximum relay frame: 1 MiB.

## Relay

Base URL is `https://luneta-relay.<account>.workers.dev`. Host connects to `wss://<base>/v1/hosts/<hostId>` with `Authorization: Bearer <hostToken>`. A new UUID host binds permanently to the SHA-256 hash of its first 32-byte random host token. Devices connect to `/v1/hosts/<hostId>/devices/<deviceId>` with a separate bearer token. Host IDs and device IDs are UUIDs. Host-only control frames are declared in `RelayHostFrame`; relay responses in `RelayNotice`. A device sends opaque encryption frames as text and receives opaque text (not wrapped). A host sends `{type:send,deviceId,data}` and receives `{type:message,deviceId,data}`. The host registers a pending device token hash with an expiry, then changes expiry to null after desktop confirmation. Revocation closes its socket. Only one host and one socket per device at a time. Replacing a socket must not let its old close event disconnect the new socket. Disconnecting the host closes device sockets. Never log content, authorization headers, tokens or pairing links.

## Pairing and encryption

QR content is JSON `RemotePairing`: v, relay (HTTPS origin), hostId, deviceId, token, secret (independent random 32-byte values encoded base64url without padding), expiresAt (Unix ms). A QR lasts five minutes, can pair one device and must be confirmed on Windows. The shared secret remains exclusively on Windows/Android.

Use libsodium `crypto_secretstream_xchacha20poly1305` for streams and `crypto_kdf_derive_from_key(32,id,'Luneta01',secret)` for direction keys: id=1 host-to-device, id=2 device-to-host. Each new socket starts a new stream and independently generated nonce. After connection both send JSON `{kind:'hello',nonce:<base64url 32 random bytes>}`. Once both hello messages exist each peer creates its outgoing stream and sends `{kind:'stream',header:<base64url header>}`. After the incoming header is accepted, application JSON messages use `{kind:'data',body:<base64url encrypted bytes>}` and TAG_MESSAGE. Additional authenticated data is UTF-8 of `LunetaRemote/1\n<hostId>\n<deviceId>\n<hostNonce>\n<deviceNonce>\n<senderRole>`; role is exactly `host` or `device`, with literal newline characters. Reject duplicate hello/header, wrong order, unknown frame kinds, invalid sizes, authentication failures and replayed records. Destroy the connection on failure. Queue application output until both streams are ready; bound the queue.

The first device request is `state` with params `{deviceName:<name>}`. Pending pairing publishes no conversations. After desktop confirmation send event `paired`, then `state` containing `RemoteView`. Requests use UUID ids; responses echo ids. Each side handles messages serially.

## Application methods

`state`, `projects`: empty params. `select`: `{tabId}`. `history`: `{projectId,query?,more?}` returns `{rows:[{id,name,at}],more}`. `open`: `{projectId,threadId}`. `fresh`: `{projectId}`. `older`: `{tabId}`. `send`: `{tabId,text,model,effort}`. `steer`: `{tabId,turnId,text}`. `stop`: `{tabId,turnId}`; a changed active turn returns `STALE`. `decide`: `{tabId,turnId,key,allow,answers?}`. `model`: `{tabId,model,effort}` changes the mobile compose defaults only. `request.status`: `{requestId}`. `push.register`: `{token,language?}`. `notification.open`: `{eventId}` resolves an opaque notification target to an allowed conversation. Successful state-changing operations return the current view and also publish state events. A device keeps an independent selected tab and compose draft. Filter every operation/view/history by paired profile and the host's current project allowlist. Remote selection never changes desktop selection.

Large outbound messages are serialized once and carried by encrypted `chunk` events with data `{id,index,total,text}`. Indexes are zero-based and sequential; a segment has at most 48,000 UTF-16 code units, and the reconstructed JSON is limited to 8 Mi code units. Receivers bound outstanding assembly state and reject conflicting or out-of-order chunks. Full state includes `full:true`; incremental state includes `turnIds` and only changed turns, retaining the current ordered turn window. Requests and state sequences remain authoritative after assembly.

Persist request id, payload digest and outcome before/after potentially mutating CLI calls. An identical completed request returns its saved result; different content under the same id fails. An interrupted dispatch stays uncertain and is never automatically resent. Limit ledger retention. Error codes include `BAD_REQUEST`, `NOT_PAIRED`, `FORBIDDEN`, `OFFLINE`, `STALE`, `UNCERTAIN`, `BUSY`, `INCOMPATIBLE`.

Push is host-only metadata: `completed` or `approval`, opaque eventId and deviceId. Only allowed/shared project events are eligible. FCM notification title is Luneta, no conversation contents/paths. Notification data includes only opaque host/device/event ids and kind. Credentials stay in Worker secrets. Duplicate eventIds are suppressed; revoked devices cannot receive new pushes.

A background Android client refreshes FCM registration with an authenticated JSON `POST /v1/hosts/<hostId>/devices/<deviceId>/push` containing `{token,language}`. Only an approved, unexpired device with its own bearer token is accepted. The endpoint does not require an active device WebSocket; registration remains revocable by Windows. Android uses constrained WorkManager retries and refreshes after FCM token rotation.

## Attachments extension 1 — Windows 2.6.0 / Android 1.1.0
This section is the shared implementation contract. Protocol and encryption remain version 1; the relay requires no changes. Approved views advertise `capabilities.attachments` with the constants in `remoteAttachmentLimits` (`version:1`). Absent capability means text-only operation. Old Android 1.0.0 clients may ignore new fields and continue sending their existing requests.

Every attachment request includes `{tabId,uploadId}` (uploadId is a UUID generated and retained by the phone, canonicalized to lowercase by the host). Authorization repeats the approved device, active profile and project allowlist checks on every call. Uploads are bound to that exact device/profile/project/tab and its conversation at begin; changing selection never retargets them. Replacing the conversation in the same tab returns STALE. An initially empty tab may create its first conversation during send. Access and material paths are rechecked immediately before CLI task dispatch.

| Method | Additional params | Result |
| --- | --- | --- |
| `attachment.begin` | `name,mime,size,sha256` | `{attachment:RemoteAttachment}` |
| `attachment.chunk` | `offset,data` | `{attachment:RemoteAttachment}` |
| `attachment.status` | none | `{attachment:RemoteAttachment}` |
| `attachment.finish` | none | `{attachment:RemoteAttachment}` |
| `attachment.cancel` | none | `{cancelled:true}` |

`size` is a positive byte count. `sha256` is 64 lowercase hex characters of the complete original bytes. `name` is a single Windows-safe filename, 1–160 UTF-16 code units, with no control characters, path separators, reserved characters/names, or trailing dot/space. `mime` is an ASCII media type without parameters. PNG/JPEG/WebP images use `image/png`, `image/jpeg`, `image/webp`; the host verifies their magic bytes and rejects other image media types. Any other file format can be transferred as a file (including `application/octet-stream`); it is never executed or opened automatically.

Limits in bytes: image 10 MiB; other file 20 MiB; a send has at most six unique attachments and 32 MiB total. A chunk is at most 196608 decoded bytes, standard padded base64 (not base64url). Each upload accepts at most 512 chunks (`maxChunks`) to bound disk metadata; use full-size chunks except for the final part. Offsets are byte offsets. Send chunks sequentially from the received value returned by the host. An exact repeated stored chunk is accepted without counting it twice; a conflicting chunk or a gap returns STALE. Begin is idempotent for identical metadata and conflicts return STALE. Finish requires all bytes and verifies SHA-256 and image type; repeating it returns the ready descriptor.

`RemoteAttachment` contains `{id,name,mime,kind,size,received,state,expiresAt,requestId?}`. `id` is uploadId, `kind` is image/file, `state` is uploading/ready/submitted, expiresAt is Unix milliseconds (24 hours from begin). Status after reconnect/restart is authoritative; STALE means the phone must restart that upload with a new UUID. Cancel removes an unsubmitted upload and is repeatable, including when missing. Submitted uploads cannot be cancelled or reused in another request.

Extend `send` with optional `attachmentIds:string[]` containing ready upload UUIDs. Text, model and effort remain required; steer remains text-only. Phone retains draft/materials until the existing request ledger confirms the send. Persist the complete immutable send request ID and payload. Retry/status uses that same ID: an identical completed request returns the original result and a dispatching request returns UNCERTAIN; a changed payload returns STALE. Submitted descriptors expose requestId. Never automatically resend uncertain tasks under a new ID.

Quotas reserve declared sizes for incomplete, ready and unsettled submitted transfers: 128 MiB / 24 uploads per device, 512 MiB / 96 uploads per host; BUSY means capacity is exhausted. Confirmed sends release staged chunk capacity but keep submitted metadata until expiry. Staging metadata and chunks use Windows safeStorage in the private remote-uploads directory, survive reconnect/restart and expire automatically. Revoking a device removes its staged data.

Only when sending does the host materialize bytes in the selected project at `.luneta/attachments/<uploadId>/<name>`; these project materials are ordinary unencrypted files retained for the task. The host rejects symlinks/junctions and conflicting existing files. Images enter the existing CLI image path; other files enter its project-file mention path. Conversation attachment metadata contains original names/kinds, never host paths or full binary data. The phone previews its own selected image/file locally; upload responses provide metadata and verified progress only.

Existing BAD_REQUEST, STALE, FORBIDDEN, OFFLINE, NOT_PAIRED, BUSY and UNCERTAIN semantics apply. Sending images to a model without image support returns INCOMPATIBLE before a CLI dispatch. Upload chunks do not emit full conversation snapshots and are excluded from the ordinary 120-requests/minute limit; they have a separate limit of 1200/minute per connection and remain bounded by storage/chunk quotas.

The host persists opaque notification-to-tab targets locally. Opening one repeats the active-profile and current project allowlist checks; missing or inaccessible targets return `STALE`. Android notifications use generic localized completion/approval text, and denied notification permission leaves chat available.
