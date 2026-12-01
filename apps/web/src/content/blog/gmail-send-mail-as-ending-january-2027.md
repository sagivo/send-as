---
title: "Gmail Send Mail As Ending in January 2027: Your Options"
description: "Gmail's Send mail as ends for non-Google addresses in January 2027. Find which situation you are in and what to do about it, from forwarding to Workspace."
pubDate: 2026-12-01
tags: ["Gmail change 2027", "Alternatives"]
faqs:
  - q: "When is Gmail removing Send mail as?"
    a: "Google's notice says Send as for third-party (non-Google) accounts, Gmailify and POP fetching are fully removed in January 2027. Until then they still work, but from Q3 to Q4 2026 Gmail may restrict new configurations."
  - q: "Who is affected by the Gmail Send mail as removal?"
    a: "People who send from addresses that are not Google accounts, such as Yahoo, Hotmail or a custom domain hosted elsewhere. Google Workspace addresses and Gmail-to-Gmail aliases are not affected, and forwarding into Gmail keeps working."
  - q: "Do I need to do anything before January 2027?"
    a: "If you send as a non-Google address from Gmail on the web, yes. Pick a replacement, test it before the cut-off, and keep your existing Send mail as entry until the replacement works. Nothing needs to change for incoming forwarded mail."
  - q: "What are my options after Send mail as ends?"
    a: "Google suggests your provider's own site or app, a desktop mail client over IMAP and SMTP, or Google Workspace for a custom domain. A browser extension that adds a From picker to Gmail is a further option, with its own trade-offs."
related:
  ["will-gmail-send-as-stop-working-faq", "gmail-send-as-alternatives-2027", "before-gmail-send-as-ends-checklist"]
---

Gmail's "Send mail as" stops working for non-Google addresses in January 2027. If you use a free Gmail account to reply as `you@yourbusiness.com`, Yahoo or Hotmail, that sending path ends. Receiving through forwarding keeps working, and Google Workspace addresses are not affected. This is what [Google's notice](https://support.google.com/mail/answer/17101213?hl=en) says (checked 2026-12-01).

## What is Gmail removing, and when?

Google's notice describes three removals, all in January 2027:

- **Send as** for third-party (non-Google) accounts.
- **Gmailify**, which applied Gmail's spam protection and organization to other providers' accounts.
- **POP fetching**, where Gmail pulls mail from another account.

Adding or syncing third-party accounts in Gmail on the web is already discontinued. Between Q3 and Q4 2026 the features still work, but Gmail may restrict new configurations. For the dated version, see our [timeline of the shutdown](/blog/gmail-send-as-shutdown-timeline).

## What is not changing?

Per the same notice: forwarding from a third-party account into Gmail, IMAP/POP/API access to Gmail from other apps, Gmail-to-Gmail aliases, Google Workspace addresses, mail you already imported, and adding third-party accounts in the Gmail mobile apps. The notice is internally unclear about sending from third-party accounts in the mobile apps, so check your own app before you rely on it. A longer list is in [which aliases survive](/guides/which-gmail-aliases-survive).

## Which situation are you in?

Find your row. The right-hand column is what to do first.

| Your situation                                                  | Affected?                   | First step                                                                                                                 |
| --------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Custom domain on Google Workspace                               | No                          | Nothing. Confirm it really is a Workspace address                                                                          |
| A second Gmail address you own, set as an alias                 | No (Gmail-to-Gmail)         | Nothing                                                                                                                    |
| Custom domain on cPanel, GoDaddy or similar, read in free Gmail | Sending: yes. Receiving: no | Keep forwarding, choose a way to send ([setup](/docs/setup))                                                               |
| Custom domain with Cloudflare Email Routing only                | Sending: yes                | Email Routing only receives, so add a sending provider ([guide](/guides/send-from-gmail-cloudflare-email-routing))         |
| Yahoo or Hotmail address sent from Gmail                        | Yes                         | Use the provider's own site or app ([Yahoo](/guides/send-as-yahoo-from-gmail), [Outlook](/guides/outlook-hotmail-send-as)) |
| Gmail pulls another account by POP                              | Yes                         | Set up forwarding at the other provider ([POP alternatives](/guides/pop3-alternative))                                     |
| Gmailify linked to another account                              | Yes                         | Forward that mail into Gmail instead ([Gmailify](/guides/gmailify-replacement))                                            |

Not sure which row you are? Our post on [how to check whether Gmail uses Send mail as or POP](/blog/check-if-gmail-uses-send-mail-as-or-pop) walks through the audit.

## What are the options for sending from a custom domain?

| Option                                 | Keeps Gmail's interface | Main trade-off                                                                  |
| -------------------------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| Google Workspace with your domain      | Yes                     | Paid per user, moves your mailbox to Google. Google's suggestion for businesses |
| Provider's webmail or app              | No                      | Read in one place, reply in another                                             |
| Desktop mail client over IMAP/SMTP     | No                      | A second inbox to manage                                                        |
| A browser extension with a From picker | Yes, desktop browsers   | Depends on Gmail's page, which can change                                       |

The first three are the ones Google itself points to. Our [Workspace comparison](/guides/google-workspace-vs-sendas) helps if you are weighing that, and [custom domain email without Workspace](/guides/custom-domain-email-without-workspace) covers the cheaper route. Google also warns that third-party tools replicating Send as often need your credentials or OAuth tokens, which carries security and privacy risk. Judge any tool by [that standard](/blog/is-gmail-send-as-extension-safe), including ours.

## What should you do before January?

1. Work out which situation above is yours.
2. Keep your existing Send mail as entries and POP accounts. Do not delete anything until a replacement has passed a real test.
3. Confirm your forwarding into Gmail works.
4. Check your domain's SPF, DKIM and DMARC records, because delivery depends on them whichever option you choose.
5. Test the replacement with a message to an address at a different provider, weeks before the cut-off rather than on the day.

## Why is Google making this change?

Google's notice does not give a detailed rationale beyond ending support for third-party accounts in Gmail on the web. We will not guess at motives. What matters for you is the practical effect: Gmail on the web becomes a place to read Google accounts, plus whatever you forward into it.

## What about the mobile apps?

Google says adding and using non-Google accounts in the Gmail apps for Android, iPhone and iPad is unchanged, and suggests the apps as an option. The notice is unclear on whether sending from a third-party Send as entry continues in the apps, so test on your own phone before you rely on it. Browser extensions do not run in the mobile apps, so any extension-based option covers desktop only.

## How much does each option cost in effort?

Workspace is the least work and the most money, because it replaces your mailbox rather than patching it. A desktop client is free but changes your daily habit. An extension keeps your habit, and costs a short setup plus the ongoing risk that Gmail's page changes. None of these is wrong; choose by how much change you can tolerate and whether you need replies to stay in Gmail.

## What to do next

Work through the [pre-shutdown checklist](/blog/before-gmail-send-as-ends-checklist), which puts these steps on a calendar. If you want to keep Gmail's compose window, [Send As](/install) is one open-source option that adds a From picker for desktop Chrome and Firefox; it is not available in the browser stores yet, does not work in the mobile apps, and billing is not live, so nothing can be bought and there is no charge during the beta. Read its [limits](/docs/limits) first.
