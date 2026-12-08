# Permission justifications

Paste these into the Chrome Web Store "Privacy practices" tab and into AMO's reviewer notes.

## Required permissions

**`storage`**: Saves the user's settings (sending addresses, relay URL, preferences) and the passphrase-encrypted API keys/secrets in the browser (`chrome.storage.local`), plus the unlocked key for the current browser session (`chrome.storage.session`, memory only). Nothing is synced or sent to the developer.

**Host permission `https://mail.google.com/*`**: The content script that adds a "From" picker to Gmail's compose window, reads the message being sent (recipients, subject, body) when the user presses Send with a non-Gmail address selected, and hands it to the user's own sending service. This is the extension's single purpose and does not run on any other site.

## Optional permissions (requested at runtime, one origin at a time)

**`optional_host_permissions: https://*/*`**: Declared as optional so the extension can ask, when the user saves an address, for access to _only_ the sending service they chose: their own relay Worker (a `*.workers.dev` or custom-domain URL the user deploys) or one of the provider APIs (`api.resend.com`, `api.postmarkapp.com`, `api.sendgrid.com`, `api.mailgun.net`/`api.eu.mailgun.net`). A relay can live on any domain the user owns, so the pattern cannot be narrower. The browser shows each permission prompt, and the extension never requests broad access.

**`identity`** (`optional_permissions` on Chrome; `permissions` on Firefox because Firefox's WebExtensions schema does not allow `identity` as an optional permission and shows no install prompt for it): Used only when the user clicks "Sign in with Google" in the popup to use the Send As relay. It calls `launchWebAuthFlow` with the scopes `openid email` (identity only; no Gmail or other Google API access) and is never invoked for any other sending option.

**Host `https://relay.getsendas.com/*`** (inside the optional `https://*/*` pattern): the Send As relay, requested together with `identity` when the user logs in. The extension uses it to send and to read the account's address list (the addresses are managed on getsendas.com).

## Not requested

`tabs`, `cookies`, `webRequest`, `history`, `<all_urls>` and any remote-code or `eval` capability. The extension's CSP is `script-src 'self'; object-src 'self'`. There is no analytics, telemetry or crash reporting.

## Data handling summary (for the store questionnaires)

- **Data collected by the developer:** none, unless the user chooses the optional Send As relay. Then the relay receives the user's Google account email (identity only), the domain they verify, and the messages they send (forwarded to our email provider and not stored or logged). With any other option the extension makes no request to the developer.
- **Data the extension handles locally:** the content of messages the user chooses to send with a custom address (read from the Gmail compose window and sent only to the user's own provider/relay), and credentials the user enters (stored encrypted on the device).
- **Sold or shared with third parties:** no. **Used for unrelated purposes:** no. **Used for creditworthiness/lending:** no.
- Chrome "data usage" categories to tick for handling (not collection by the developer): _Personal communications_ and _Authentication information_, with the certifications "I do not sell…", "I do not use…", "I do not use…" all affirmed.
