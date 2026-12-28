# Browser Care

The optional companion is for one regular Chrome or Edge profile on this PC. The desktop app can still check browser cache files without the companion. Browser Care does not read your passwords, form contents, search terms or cookie values.

## Connect a profile

1. Open **Privacy → Browsing data** in the installed Windows app and choose **Set up**. Review the local changes and choose **Prepare**.
2. Open the extension folder from the app. In the intended browser profile, visit `chrome://extensions` or `edge://extensions`, enable developer mode and choose **Load unpacked**. Select the folder shown by CleanMyWindows. This build is distributed with the app, outside the browser stores. Respect any restrictions on managed PCs.
3. Keep the desktop app running. Open Browser Care from the extensions menu, choose the connection tab and enter the eight-digit code shown by the app. It expires in five minutes and works once. Enter it only in the extension you just loaded.
4. Choose the features you want to use. The browser asks for access when you first use each feature. No optional permissions are granted at install time.

The extension only requires local storage to start. Tab access allows it to group ordinary web pages in the current profile. Private windows are excluded. Pausing discards a page until it is revisited. Save unsent changes first. Active, pinned, audible, loading and protected tabs are skipped. The duplicate view compares full URLs and always keeps a copy. Browser sessions without a known creation time do not count as old. Shared or unavailable memory measurements are never assigned to each tab as an estimate. Chrome limits the [processes API](https://developer.chrome.com/docs/extensions/reference/api/processes) to particular channels. Expect activity sorting and no per-tab memory numbers in the standard build.

## Review browsing data

The extension uses the browser's [browsing data API](https://developer.chrome.com/docs/extensions/reference/api/browsingData). Check profile sync before proceeding. Browser history and the download log can each be cleared for a time period. This leaves downloaded files in place. Site exclusions apply only to site data. Enter a single origin for cache, local storage or cookies. Cookies can be cleared across the entire registrable domain. A possible overlap with an exclusion blocks the cookie operation. A shared suffix can cause a conservative refusal. Review sites first and save any unsaved changes. You may need to sign in again.

Open **Browser settings → Recently closed tabs → Show** to review individual web tabs from this profile. Browser Care asks for [sessions access](https://developer.chrome.com/docs/extensions/reference/api/sessions) separately. It rechecks the ID, URL and close time before restoring a single tab. The list excludes private windows and entire closed windows. Session data stays inside the browser.

Use the built-in browser pages linked from Browser Care for account search history, sync, form details and session restoration. CleanMyWindows does not alter session files or private browser databases.

## Local connection

The packaged [Native Messaging host](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) uses the desktop executable. The current user's Chrome and Edge host registrations allow only extension ID `nmojlplildckhjfeihkkfbjamfchgaag`. Browser Care never launches the full application for a background report. The host checks a running application, a protocol version and the profile pairing. It accepts a limited set of messages with bounded size. Only counts, browser name and last refresh time are shown in the desktop app. No tab URL or title is sent.

**Confirm downloads** is a separate, optional permission for new downloads. The extension sends the completed file path and size locally while the app is running. The app verifies the file under Downloads and saves a hashed path, file identity, size, modification time, receipt time and browser name. It stores at most 4,000 receipts, never a URL. Changed, moved, private, excluded or unverified files cannot claim a confirmed origin. Receipts cannot reconstruct a complete download history.

**Identify web messengers** is a second opt-in and is off by default. For new, completed [browser downloads](https://developer.chrome.com/docs/extensions/reference/api/downloads) the extension can label Telegram Web, WhatsApp Web and Discord Web. The initial and final origin have to match the same approved HTTPS web app, including [blob URLs](https://url.spec.whatwg.org/#concept-url-origin) with that origin. An unrelated referrer, private session, another extension or warning from the browser prevents attribution. The desktop receives only a fixed service code in addition to the download receipt. No host name, URL or message is added to it. Files saved by native messenger clients have no browser receipt. Unconfirmed downloads stay in the unknown group.

To stop sharing, disconnect the profile and revoke optional permissions in Browser Care. Choose **Disconnect** in the desktop app to remove the user-level host registration, pairing, counts and download fingerprints. Remove the extension in your browser if you no longer want it. The unpacked extension files stay on disk until you remove them. If you move the portable EXE or switch profiles, disconnect on both sides and repeat setup.

## Verification

Run `npm run test:browser` for policy and manifest checks. Set `CHROME_TEST_BINARY` to a Chrome for Testing executable to exercise an unpacked extension in a temporary empty profile. A second temporary profile tests duplicate closing and cross-site isolation on synthetic pages with a test-only grant. Set `CHROMIUM_PATH` to exercise the English and Russian panels with fixture data. The tests never attach to an existing profile. Full Windows host pairing and managed Edge policies require verification on a Windows machine.
