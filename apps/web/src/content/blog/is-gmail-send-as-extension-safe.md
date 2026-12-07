---
title: "Is a Gmail Send As Extension Safe? A 7-Point Checklist"
description: "Is it safe to use a Gmail send as extension? Seven questions to ask any replacement tool, and an honest self-assessment of Send As against each one."
pubDate: 2026-12-01
tags: ["Privacy & security", "Gmail change 2027"]
faqs:
  - q: "Is it safe to use a Gmail send as extension?"
    a: "It depends on the extension. Check which permissions it asks for, where your credentials are stored, whether your mail passes through the vendor's servers, whether it is open source, and whether it uses telemetry or Gmail API scopes."
  - q: "Why does Google warn about Send as replacement tools?"
    a: "Google's notice says third-party tools replicating Send as often require your email credentials or OAuth tokens, which can expose your account to security and privacy risks. Google says it cannot guarantee their safety, reliability or data practices."
  - q: "Should an extension ask for access to my whole Gmail?"
    a: "A Send as replacement should not need to read your inbox. Be wary of broad Gmail API scopes. Prefer tools that only work on the compose window, and verify what they request in the install prompt."
  - q: "Can an open-source extension still be unsafe?"
    a: "Yes. Open source lets you inspect and build the code, but a malicious update or a compromised browser profile is still a risk. It makes verification possible; it does not guarantee safety."
related:
  ["how-send-as-protects-your-passwords", "why-send-as-does-not-use-the-gmail-api", "gmail-send-as-alternatives-2027"]
---

Whether a Gmail send as extension is safe depends on the tool, so judge it against a checklist rather than a promise. Ask what permissions it requests, where your credentials live, whether your mail passes through the vendor's servers, whether the code is open, and whether it uses telemetry or Gmail API scopes. [Google itself warns](https://support.google.com/mail/answer/17101213?hl=en) about such tools (checked 2026-12-01).

## What does Google warn about?

Google's notice cautions that third-party tools or browser extensions that replicate Send as often require your email credentials or OAuth tokens, which can expose your account to security and privacy risks. It says it cannot guarantee their safety, reliability or data practices, and recommends its own options: your provider's site or app, a desktop client, or Workspace.

That warning is reasonable and we take it seriously. You should apply it to every tool, including ours. If you would rather not trust an extension at all, the [alternatives](/blog/gmail-send-as-alternatives-2027) are legitimate.

## The 7-point checklist

| #   | Question                                               | Good answer                                                      | Red flag                              |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------- | ------------------------------------- |
| 1   | What permissions does it ask for?                      | Few, scoped to Gmail's page, extra sites requested one at a time | "Read all data on all sites"          |
| 2   | Does it use Gmail API scopes or OAuth to your mailbox? | No                                                               | Broad mailbox access                  |
| 3   | Where do credentials live?                             | Encrypted on your device, or your own server                     | On the vendor's servers in plain form |
| 4   | Does your mail route through the vendor's servers?     | No, or only if you choose that                                   | Always, with no alternative           |
| 5   | Is the code open and buildable?                        | Yes, with releases you can compare                               | Closed, obfuscated                    |
| 6   | Telemetry or analytics inside the extension?           | None                                                             | Undisclosed tracking                  |
| 7   | What happens if Gmail changes?                         | Fails open, Gmail's Send keeps working                           | Silently drops or blocks sending      |

You can check most of these yourself: read the install prompt, the manifest, and the network requests in your browser's developer tools while you send a test message.

## How does Send As fare against its own checklist?

We are not neutral here, so verify our claims in the [repository](https://github.com/sagivo/send-as).

1. **Permissions.** Storage and access to `mail.google.com` up front. Other sites, such as your provider's API, are requested one at a time. No tabs, cookies, history or all-sites access.
2. **Gmail API and scopes.** None. It works on Gmail's compose page and cannot read your mailbox through an API. It does read the compose window you are using, and the conversation you are replying to to preselect the address.
3. **Credentials.** API keys are stored in your browser, encrypted with a passphrase you choose. SMTP logins are secrets on a relay Worker in your own Cloudflare account. See [how it protects your passwords](/blog/how-send-as-protects-your-passwords).
4. **Routing.** With your own provider key or your own relay, nothing goes through us. The optional hosted Send As relay is the exception: it is the one server we run, you sign in with Google (identity only), it stores accounts, verified domains and subscription state, and it does not store message content. Billing is not live yet.
5. **Open source.** MIT licensed, in the repository, so you can read it or build it yourself.
6. **Telemetry.** None.
7. **Gmail changes.** If a needed part of the page is missing, it steps aside and Gmail sends normally.

Read the full threat model in the [privacy model](/docs/privacy-model) and why we avoid the Gmail API in [why Send As does not use the Gmail API](/blog/why-send-as-does-not-use-the-gmail-api).

## What can't it protect you from?

- A compromised device or browser profile can read what the extension can. The passphrase protects stored keys at rest, not while in use.
- A forgotten passphrase cannot be recovered by anyone, including us.
- Anyone who holds a Gmail app password, if you choose the optional IMAP Sent copy, can read your whole mailbox over IMAP. The default copy method needs no Gmail credential.
- Your provider sees your mail, as with any sending route.
- A malicious update is a real risk for any extension.
- Gmail can change its page and break the integration.

## How can I check an extension myself?

Install it in a separate browser profile first. Look at the permissions prompt, and open the extension's page in your browser's extension manager to see which sites it can access. Then open developer tools, send a test message, and watch the network requests: you should see calls only to the destinations the vendor says it uses. If the vendor claims nothing goes through its servers, requests to its domain would contradict that.

## What about the extension's update channel?

Extensions update automatically in most browsers. That is convenient and also the main way a trusted extension could turn bad, through an ownership change or a compromised account. Prefer tools with public releases you can compare, and be cautious if a tool changes owners or permissions suddenly. Browsers ask you to approve new permissions, which is a useful tripwire; do not click through it.

## What to do next

Run the checklist on whichever tool you consider, including your own provider's app. If you want to evaluate Send As, start with the [privacy model](/docs/privacy-model), then [install it](/install) to inspect it. It is desktop Chrome and Firefox only (on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/), not yet in the Chrome Web Store), and has no charge during the beta since billing is not live.
