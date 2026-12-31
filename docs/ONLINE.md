# Optional provider connections

CleanMyWindows works without a web account. Local sync scans, provider storage and mail review use separate commands. No account is connected on startup. Online connections are a preview and require a registered desktop application for the service. This repository does not ship a shared developer identity. The app asks for the public client identifier or an installed-app JSON during setup. Never paste passwords or access tokens.

## Local sync folders

Use **Cloud → Cloud folders** to choose a registered sync root on the computer. Personal and work folders are separate. A manual source stays in this session and is read-only. Choose the streaming or mirror folder for Google Drive explicitly. No status is inferred from a folder name.

Windows supplies [sync roots](https://learn.microsoft.com/en-us/uwp/api/windows.storage.provider.storageprovidersyncrootmanager.getcurrentsyncroots). Dropbox also publishes [folder locations](https://help.dropbox.com/installs/locate-dropbox-folder). Unverified, pinned, offline or read-only items cannot be marked for release. Local previews are limited to verified resident OneDrive images with a Windows [cached or embedded thumbnail](https://learn.microsoft.com/en-us/uwp/api/windows.storage.fileproperties.thumbnailoptions). Enumeration never opens file contents. Folder selection and the map use the current filters. A timestamp for last access is approximate and can be unavailable.

**Online only** asks the OneDrive client to release local storage. The app checks the same placeholder, synchronization state and resident size again. Requested bytes and confirmed released bytes are separate. Delayed responses can remain unconfirmed. Releasing a local copy does not delete the provider original.

## Set up a web session

As the end of a cloud list approaches, the app requests the next page. Search filters loaded names. An interrupted page can be retried without discarding the rows already displayed.

Use **Cloud → Online access**. Each connection is scoped to an individual account. The installed application opens the system browser and listens for a short time on the local loopback interface. Authorization uses the authorization code flow with PKCE and a per-request state. A read session lasts until the token expires, you disconnect, or the desktop process exits. Closing the window to the tray keeps the process alive. Tokens are held by the native process. The webview never receives them. No refresh token is saved.

| Provider | Registration | Initial access | Additional access on explicit change |
| --- | --- | --- | --- |
| OneDrive | [Public Microsoft desktop application](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url) using the localhost loopback URI `http://localhost`. Allow personal and work accounts as needed. | Delegated `Files.Read` | `Files.ReadWrite` |
| Google Drive | [Desktop OAuth client](https://developers.google.com/identity/protocols/oauth2/native-app) with the Drive API enabled. Import an installed-client JSON if the project requires a client secret. | `drive.metadata.readonly` | `drive` for moving an existing file to trash |
| Dropbox | [Scoped Dropbox app](https://developers.dropbox.com/oauth-guide) with the exact redirect `http://localhost:53683/`. Full Dropbox access is needed to list files outside an app folder. | `account_info.read`, `files.metadata.read` | `files.content.write` |
| Gmail | A separate [Google desktop project](https://developers.google.com/workspace/gmail/api/auth/scopes) with Gmail API enabled is recommended. | `gmail.metadata` | `gmail.readonly` for body or attachment details and `gmail.modify` for a confirmed archive or trash action |

Enable the requested scopes and add test users when required by the provider. Google restricts some scopes and may require review before broader distribution. A provider may show a more general access description than the operation you select. Each change requests a separate session, verifies the same account again and discards the additional grant after the operation.

**Disconnect** removes the local session and its working list. It does not erase provider data or remove the provider's own grant. Use **Manage provider access** to withdraw the grant. For a managed Microsoft organization use the organization's consent portal. Revocation may affect other features connected through the same provider project.

## Cloud file review

Files and folders are listed one page at a time. Search and sorting use loaded rows. Provider quotas are a snapshot at sign-in. Team limits can be unavailable. Provider bytes are never added to disk usage on this PC. Local OneDrive correlation uses [fast shell metadata](https://learn.microsoft.com/en-us/windows/win32/api/propsys/ne-propsys-getpropertystoreflags) from the last local scan. Both the [file identifier](https://learn.microsoft.com/en-us/windows/win32/properties/props-system-storageproviderfileidentifier) and remote URI must agree. Missing or ambiguous evidence leaves the match unknown.

**Delete everywhere** is a separate, single-file action. The review shows the provider, account and filename and requires an explicit checkbox. Read-only items, folders, known shared objects and unverified revisions cannot be removed. The native process compares the reviewed ID, revision and parent before and after the second sign-in. The provider may still reject an action.

| Provider | Operation |
| --- | --- |
| OneDrive | [Graph removal](https://learn.microsoft.com/en-us/graph/api/driveitem-delete) uses the reviewed eTag in If-Match. |
| Google Drive | [Move to trash](https://developers.google.com/workspace/drive/api/guides/delete) uses a metadata update after re-reading the version. There is a race if the file changes between that check and the update. |
| Dropbox | [Delete a file](https://github.com/dropbox/dropbox-api-spec/blob/main/files.stone) by ID with parent_rev. Recovery depends on the plan. |

A network failure during a change leaves the result unconfirmed. Check the provider before retrying. No remote action is part of Smart Scan. History records the service, a pseudonymous account reference and outcomes. It omits filenames and paths. Cloud removals and local releases have independent counters.

## Verification boundary

Tests use simulated provider responses and isolated browser contexts. Windows builds are compiled separately. Live account consent, enterprise policies, real sync clients, provider recovery and actual cross-device effects require disposable test accounts and a Windows host. Do not use valuable data for acceptance testing.

## Gmail

Open **My Tools → Gmail** or **Settings → Manage accounts**. Choose a Google desktop client with the Gmail API enabled. The installed app opens Google sign-in. In demo mode all messages and provider responses are fixtures.

The first page requests [message metadata](https://developers.google.com/workspace/gmail/api/reference/rest/v1/Format). Scrolling near the bottom requests another page. Stop between messages and resume when ready, or use **Review all** to process all remaining pages. The session retains up to 20,000 headers per mailbox. Remaining counts are estimates. Results are grouped by sender address. Unknown addresses stay separate. Protecting a sender lasts for the current mailbox view. Important, starred, sent, draft and trashed messages are excluded from bulk actions. Spam is isolated by its existing Gmail label. The Trash tab is read-only. Messages with both Spam and Trash labels stay in Trash. Emptying a local Windows Recycle Bin cannot affect Gmail.

An explicit size check requests MIME metadata for at most 100 messages at once. The message view lists up to 100 attachment names and sizes for each checked message. Search includes these names in the active mailbox. Parts are not downloaded to disk. Classic Outlook temporary files are reviewed separately in My Tools. A local cache folder cannot establish the mailbox, whether a copy is edited or whether an original is still available. These copies remain protected.

The five collections use the loaded headers. They show promotions older than six calendar months, automated mail older than a month, unread mail older than three months, archived mail and frequent senders. Frequent means at least five messages in the last 30 days. The automatic-mail check uses the Auto-Submitted header or common sender patterns. No collection is selected by default. Overlapping matches share a single ID.

Attachment sizes require a separate read-only grant. The app requests [partial metadata](https://developers.google.com/workspace/gmail/api/guides/performance) for the MIME parts without their contents. An unknown size is distinct from a measured absence of attachments. A text preview uses another read grant, retrieves the message in memory and shows only plain text. The reader does not open embedded URLs or retrieve external images. It does not write attachments to disk. Unsupported, unusually nested or oversized messages may have no preview.

Archive removes the [Inbox label](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/modify). Trash uses the provider's [trash action](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/trash). Neither permanently deletes messages. The app reviews up to 100 visible messages, checks for changes, applies the confirmed action individually and verifies the resulting labels. Hidden items stay out of the review. Unconfirmed writes must be checked before further action. Retryable errors have a separate review. History stores counts and outcomes, excluding senders, subjects and body text.

The subscription manager identifies list headers and bulk senders. **Open in Gmail** leads to the message at Gmail, where the user can review [Google's unsubscribe options](https://support.google.com/mail/answer/15621070?hl=en). No sender-provided URL is opened and no message is sent. The app cannot verify completion in Gmail. Optional archive and trash operations have their own confirmation and result.

For local checks use Node 22.18 or later and run `npm run test:mail`. Run the app scenarios with `npm run test:features -- mailbox mailEnglish onlineDrive cloudSources onedrive`. All of these tests are offline.
