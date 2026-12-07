---
title: "Thunderbird or Apple Mail Instead of Gmail Send As"
description: "Use Thunderbird or Apple Mail with custom domain email over IMAP and SMTP after Gmail's Send as ends. What you need, how it works and the trade-offs."
pubDate: 2026-12-01
tags: ["Alternatives"]
faqs:
  - q: "Can I use Thunderbird with custom domain email?"
    a: "Yes. Add your domain mailbox as an account using your host's IMAP and SMTP settings. Thunderbird then reads and sends as that address, independent of Gmail. Google lists a desktop mail client over IMAP/SMTP as one of its suggested alternatives."
  - q: "Does Apple Mail work with a custom domain on shared hosting?"
    a: "Yes, if your host offers IMAP and SMTP for the mailbox. Add it as an other mail account with your full address, the mailbox password or app password, and the host's server names and ports."
  - q: "Will a desktop client replace Gmail's Send mail as?"
    a: "It replaces the sending, but not the Gmail interface. You manage your custom address in a separate app, so you have two inboxes unless you also point Gmail at it differently."
related: ["gmail-send-as-alternatives-2027", "use-your-hosts-webmail-instead-of-gmail", "smtp-port-465-vs-587-vs-2525"]
---

Yes, you can use Thunderbird or Apple Mail for custom domain email. Add your mailbox as an account with your host's IMAP (receiving) and SMTP (sending) settings, and you can read and reply as `you@yourbiz.com` without Gmail's "Send mail as". Google lists this route in [its notice](https://support.google.com/mail/answer/17101213?hl=en) as an official alternative. The cost is leaving Gmail's interface for that address.

## Why a desktop client is a legitimate replacement

From January 2027, Google removes "Send as" for third-party accounts. It says IMAP, POP and API access to Gmail from clients like Thunderbird and Apple Mail is unchanged, and it suggests a desktop client with IMAP/SMTP to manage several accounts in one place.

This approach involves no browser extension, no relay and no new vendor. Your mail client talks directly to your host.

## What you need before you start

- **A real mailbox** on your domain, not just a forwarder. Forwarding services such as Cloudflare Email Routing do not host a mailbox you can log in to. See [forwarding vs sending](/blog/forwarding-vs-sending-what-forwarding-cannot-do).
- **The mailbox password**, or an app password if your provider requires one. This is the mailbox login, not your hosting account login.
- **Server settings:** the incoming (IMAP) host, the outgoing (SMTP) host, ports and security type.

Our [SMTP presets](/docs/smtp-presets) list verified host, port and security values for Yahoo, iCloud, Fastmail, Zoho, GoDaddy, cPanel and others (checked 2026-12-01). For cPanel hosts the [cPanel guide](/help/cpanel) shows where to find the values under Connect Devices.

## The general setup, step by step

1. Open the account setup in Thunderbird (Account Settings, then Account Actions, then Add Mail Account) or in Apple Mail (Mail menu, Add Account, Other Mail Account). Menu names vary by version.
2. Enter your name, your full address and the password.
3. If automatic detection fails, choose manual configuration and enter the IMAP and SMTP hosts.
4. Pick the security type your provider documents. In general, port 465 uses implicit SSL/TLS and 587 uses STARTTLS. See [465 vs 587 vs 2525](/blog/smtp-port-465-vs-587-vs-2525).
5. Use the full email address as the username unless your provider says otherwise.
6. Send a test to an address you own and reply to it.

## Common problems

- **Authentication failed (535).** Usually the normal account password was used where an app password or SMTP key is required.
- **Wrong server name.** Some hosts use their own server name instead of `mail.yourdomain.com`; check your host's page.
- **Sent mail goes to spam.** The client sends through your host, so your domain's SPF, DKIM and DMARC records matter. Check them with a test to an unrelated Gmail account and use Show original.

## Desktop client vs staying in Gmail

|                                 | Thunderbird / Apple Mail                                | Gmail plus a sending tool           |
| ------------------------------- | ------------------------------------------------------- | ----------------------------------- |
| Gmail search, labels and layout | No                                                      | Yes                                 |
| One unified inbox               | Yes, inside the app                                     | Yes, inside Gmail                   |
| Works offline                   | Yes                                                     | Limited                             |
| Works on mobile                 | Apple Mail on Apple devices; others have their own apps | Desktop browser only for extensions |
| Sent copy kept with the mailbox | Yes, automatically                                      | Needs a copy setup                  |
| Third-party code in Gmail       | None                                                    | An extension                        |

The honest summary: a desktop client is the lowest-risk option because it adds nothing between you and your provider. If you already enjoy a mail app, it is probably the right answer. If you search and organise in Gmail all day, you will miss it.

## Can you do both?

Yes. Many people keep forwarding into Gmail for reading and archive, and use a desktop client or webmail only for replies. That brings back the two-place problem. You can reduce it by keeping the client open on your desktop and replying from there.

If you would rather reply inside Gmail, [Send As](/install) is an open-source extension that adds a From picker to Gmail and sends through your own provider's API or a relay in your own Cloudflare account. It works only in desktop Chrome and Firefox, and is on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) (not yet in the Chrome Web Store). It is not affiliated with Google.

## Security notes

Your mail client stores your password locally, so use your operating system's disk encryption and a strong login. Prefer app passwords where your provider supports them, and do not reuse your main password.

## Tips for running two accounts well

- Give each account a clear colour or name so you know which address you are replying from.
- Set the default sending identity per account, and check the From line before you press send.
- Turn on a signature for the business address only.
- Keep forwarding into Gmail on if you want a searchable archive there.
- Test sending from the client to a Gmail you own, then open Show original to confirm SPF, DKIM and DMARC pass.

## What to do next

If you already own a mailbox on your domain, add it to Thunderbird or Apple Mail today and send yourself a test. Compare it against the other routes in [Gmail send as alternatives](/blog/gmail-send-as-alternatives-2027), and read [the setup guide](/docs/setup) if you decide to stay in Gmail.
