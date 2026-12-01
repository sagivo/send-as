---
layout: ../../layouts/GuideLayout.astro
title: Send as your GoDaddy email address from Gmail
crumb: GoDaddy
description: "Send as GoDaddy Workspace Email or Microsoft 365 (bought through GoDaddy) from Gmail with SendAs Bridge: deploy your own relay, keep forwarding into Gmail, and check SPF, DKIM and DMARC."
parent:
  name: Setup guides
  path: /help
published: December 1, 2026
updated: December 1, 2026
---

GoDaddy sells more than one kind of business email, and the SMTP server differs. Open your GoDaddy **Email & Office Dashboard** to see which one you have, and check GoDaddy's current documentation if a setting below doesn't match. Because these mailboxes use SMTP, which a browser can't speak, you deploy a small [relay](/docs/relay) to **your own** Cloudflare account and the extension sends through it.

## What you need

- A GoDaddy mailbox such as `you@yourbiz.com` and its password.
- A Gmail address that receives your forwarded mail and holds the copies.
- The [SendAs Bridge extension](/install) and a free Cloudflare account.

## 1. Find your SMTP settings

**GoDaddy Workspace Email:**

| Relay setting   | Enter                             |
| --------------- | --------------------------------- |
| `SMTP_HOST`     | `smtpout.secureserver.net`        |
| `SMTP_PORT`     | `465` (or `587`)                  |
| `SMTP_SECURITY` | `tls` for 465, `starttls` for 587 |
| `SMTP_USER`     | The full email address            |
| `SMTP_PASS`     | The mailbox password              |
| `ALLOWED_FROM`  | `you@yourbiz.com`                 |

**Microsoft 365 bought through GoDaddy:**

| Relay setting   | Enter                  |
| --------------- | ---------------------- |
| `SMTP_HOST`     | `smtp.office365.com`   |
| `SMTP_PORT`     | `587`                  |
| `SMTP_SECURITY` | `starttls`             |
| `SMTP_USER`     | The full email address |
| `SMTP_PASS`     | The mailbox password   |
| `ALLOWED_FROM`  | `you@yourbiz.com`      |

Microsoft 365 can have **SMTP AUTH** switched off for a mailbox or tenant, and Microsoft has been tightening password-based sign-in. If the login is refused, ask your Microsoft 365 admin to enable authenticated SMTP for that mailbox, or send through an email API provider instead (see the [Cloudflare guide](/help/cloudflare)).

Some newer GoDaddy mailboxes run on a different platform with its own server name. If neither table matches your account, use the outgoing server from GoDaddy's "email client settings" page for your plan. Ports 465, 587, 2465 and 2525 work; port 25 doesn't.

## 2. Deploy your relay and connect the extension

1. Press **Deploy to Cloudflare** in the [relay docs](/docs/relay#deploy-it) and enter the settings above, plus a long random `RELAY_SECRET`.
2. In the extension add `you@yourbiz.com`, choose **Own relay**, and enter the relay URL and secret.
3. Press **Test connection**. See the full [setup guide](/docs/setup).

## 3. Keep incoming mail working and check DNS

In the Email & Office Dashboard open the mailbox and look for **Forwarding** (the exact menu name varies by plan). Forward `you@yourbiz.com` to your Gmail address, and confirm the forwarding address if GoDaddy asks.

SendAs Bridge checks these during setup. GoDaddy manages your DNS if the domain is registered there (**Domains → DNS**):

- **SPF:** one TXT record (never two) starting `v=spf1` that includes your mail platform, for example `include:secureserver.net` for GoDaddy email or `include:spf.protection.outlook.com` for Microsoft 365, ending in `~all` or `-all`. If you have two SPF records, merge them.
- **DKIM:** for Microsoft 365 the keys are CNAME records at `selector1._domainkey` and `selector2._domainkey` (we check both). Turn on DKIM signing in the Microsoft 365 admin center. For GoDaddy's own platform, follow GoDaddy's DKIM instructions, then enter your selector in the extension's DNS check if it can't find it.
- **DMARC:** a TXT record at `_dmarc.yourbiz.com`, e.g. `v=DMARC1; p=none; rua=mailto:you@yourbiz.com`.

> **One SPF record only.** A domain may have exactly one SPF TXT record. If you add a sending service, **merge** its `include:` into the existing record rather than creating a second one, and keep the total at 10 DNS lookups or fewer ([RFC 7208](https://www.rfc-editor.org/rfc/rfc7208#section-4.6.4)). Start DMARC at `p=none` with a `rua` mailbox and tighten later. Finish by sending a test to an unaffiliated Gmail and checking **Show original** for SPF, DKIM and DMARC **PASS**.

## 4. File the copy in Gmail

The extension also BCCs each message to your Gmail address so a copy exists in Gmail. Create the [one-time Gmail filter](/docs/gmail-filter): **From** `you@yourbiz.com` → **Skip the Inbox**, **Mark as read**, **Apply the label** `Sent as you@yourbiz.com`. No Google permission is needed.

Want a real Sent Mail copy instead? Your relay can add it over IMAP with a Gmail [app password](https://support.google.com/accounts/answer/185833) (needs 2-Step Verification; see the [relay docs](/docs/relay#settings-and-secrets)).

Keep your existing Gmail **Send mail as** entry until this works. See also the [SMTP presets](/docs/smtp-presets) (GoDaddy's [settings page](https://gdhelp.godaddy.com/help/server-and-port-settings-for-workspace-email-6949) lists `smtpout.secureserver.net` on 465 or 587) and [limits](/docs/limits).

## Common errors

| Message                                  | Likely cause and fix                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| Unauthorized                             | The relay secret in the extension doesn't match `RELAY_SECRET` on your Worker.             |
| Server rejected the username or password | Use the full email address. For Microsoft 365, SMTP AUTH may be disabled (ask your admin). |
| The server doesn't offer STARTTLS        | `SMTP_SECURITY` doesn't match the port. Use `tls` on 465, `starttls` on 587.               |
| Couldn't connect / timed out             | Wrong host or port. Port 25 isn't supported; use 465 or 587.                               |
| Server refused the sender address        | The login isn't allowed to send as that address. Check aliases and "send as" permissions.  |
