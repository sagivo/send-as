---
title: "Gmail Can't Add Send Mail As Address? Causes and Fixes"
description: "Gmail can't add a Send mail as address? Learn what Google has restricted before January 2027, the usual fixable causes, and what to do instead."
pubDate: 2026-12-01
tags: ["Gmail change 2027", "Setup"]
faqs:
  - q: "Why can't I add a Send mail as address in Gmail?"
    a: "Google says Gmail may restrict new configurations from Q3 to Q4 2026, and adding or syncing third-party accounts on the web is already discontinued. If your address is not a Google account, the block may be intentional rather than a settings mistake."
  - q: "Is Send mail as not working a bug?"
    a: "It may not be. Google's notice says third-party Send as is removed in January 2027 and new setups may be restricted before then. Settings errors are still possible, so check server, port and password first."
  - q: "Why does the verification email never arrive?"
    a: "Gmail sends a confirmation message to the address you add. If incoming mail for that address is not forwarded to your Gmail, or it lands in spam, you never see it. Fix forwarding first, then retry."
  - q: "What can I do instead of adding the address?"
    a: "Use your provider's website or app, a desktop client over IMAP and SMTP, Google Workspace for a custom domain, or an extension that adds a From picker to Gmail. Plan the replacement now since existing entries end in January 2027."
related:
  ["gmail-send-mail-as-ending-january-2027", "forward-custom-domain-email-to-gmail", "smtp-port-465-vs-587-vs-2525"]
---

If Gmail won't let you add a Send mail as address, it may not be your settings. Google says that from Q3 to Q4 2026 Gmail may restrict new configurations, that adding third-party accounts on the web is already discontinued, and that third-party Send as is removed in January 2027. Check the usual causes below, then plan an alternative. Source: [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) (checked 2026-12-01).

## Is Google blocking new Send mail as addresses?

Possibly. The notice says the features still work until January 2027 but that Gmail "may restrict new configurations". It also says adding or syncing third-party accounts in Gmail on the web is already discontinued; adding them in the mobile apps remains.

We cannot tell you which message Gmail shows you, since that varies. If the option is missing or the add flow fails for an address that is not a Google account, assume the change is the reason. Spending hours on server settings will not help.

If your address is a Gmail-to-Gmail alias or a Google Workspace address, it is not part of the removal, so the cause is probably one of the generic issues below.

## What are the common unrelated causes?

These are well-known problems that break Send mail as setups for ordinary reasons:

| Symptom                                    | Likely cause                                                      | Fix                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Gmail rejects the server details           | Wrong SMTP host, username or port                                 | Copy the values from your provider's mail-client settings. See [port 465 vs 587 vs 2525](/blog/smtp-port-465-vs-587-vs-2525) |
| Login fails although the password is right | Provider wants an app password or SMTP-specific password          | Create one in your provider's security settings and use it instead                                                           |
| Connection times out                       | Port blocked or wrong encryption mode                             | Try the other standard port and match SSL/TLS or STARTTLS to it                                                              |
| No confirmation email arrives              | Incoming mail for that address isn't forwarded to your Gmail      | Set up [forwarding first](/blog/forward-custom-domain-email-to-gmail), then retry                                            |
| Confirmation arrives in spam               | Spam filter catches the verification                              | Search Spam for the message and mark it as not spam                                                                          |
| Entry added but sends fail                 | Provider only lets the authenticated mailbox send as that address | Use the login that owns the address                                                                                          |

## Why does the verification email never arrive?

Gmail verifies ownership by sending a message to the address you are adding. For a custom domain, that message must reach a mailbox you can read. If your domain's mail does not yet forward to your Gmail, the message goes nowhere. Create the forwarder at your host, send yourself a test from another provider, and confirm it arrives before trying again.

## What if my provider changed its rules?

Many providers have tightened authentication in recent years, for example requiring app passwords or modern sign-in instead of the main password. Check your provider's own help page for the current mail-client settings rather than relying on a blog post, including this one.

## What can I do instead of adding a Send mail as address?

Since new third-party configurations are on their way out anyway, put your effort into a lasting setup:

- **Provider's site or app.** Simplest, but replies live outside Gmail.
- **Desktop client over IMAP/SMTP.** Google lists this as an option.
- **Google Workspace** for a custom domain. See the [comparison](/guides/google-workspace-vs-sendas).
- **A browser extension** that adds a From picker to Gmail compose. See [custom domain email without Workspace](/guides/custom-domain-email-without-workspace).

Existing entries keep working until January, so leave them alone and avoid deleting an entry you cannot re-add. The [overview of the change](/blog/gmail-send-mail-as-ending-january-2027) lays out every option side by side.

## How do I check my settings safely before giving up?

Work in this order. First, send yourself a message from another provider to the address you want to add, to prove incoming mail works. Second, gather the exact SMTP values from your provider's help page rather than guessing. Third, use the provider's own login for sending, and an app password if it offers one. If all three are right and Gmail still refuses, you are probably hitting the restriction Google describes rather than a mistake of yours.

## What not to do

Do not paste your password into a random website that promises to fix Send as, and do not reuse a main account password where an app-specific one is available. Google's notice warns that third-party replacements often need credentials or OAuth tokens, so judge any tool with our [safety checklist](/blog/is-gmail-send-as-extension-safe) before you trust it.

## What to do next

Get incoming mail forwarding right, since every route depends on it. Then choose how to send. [Send As](/docs/setup) is one open-source option that needs no new Send mail as entry in Gmail, because it works on the compose page itself; it is desktop Chrome and Firefox only (on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/); Chrome installs from GitHub for now), and has no charge during the beta since billing is not live.
