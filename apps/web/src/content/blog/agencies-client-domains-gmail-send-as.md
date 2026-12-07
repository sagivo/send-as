---
title: "Send As Client Domain in Gmail: Guide for Agencies"
description: "Send as a client domain in Gmail after January 2027: per-address costs, DNS checks for each client, credential hygiene and when Workspace is better."
pubDate: 2026-12-01
tags: ["Alternatives"]
faqs:
  - q: "Can an agency still send as a client's domain in Gmail after January 2027?"
    a: "Not through Gmail's Send mail as for non-Google addresses, which Google removes in January 2027. Agencies can use Workspace per client, the client's own webmail or app, or a tool that sends through the client's provider with proper domain verification."
  - q: "How is Send As priced for many client addresses?"
    a: "The plan is $10 per send-as address per month with unlimited addresses. Billing is not live and nothing can be bought yet, so there is no charge during the beta. Each client address counts as one."
  - q: "Who should own the credentials for a client's sending domain?"
    a: "Ideally the client owns the domain and provider account, and gives the agency a scoped key or delegated access that can be revoked. Avoid sharing the client's main password, and keep credentials in a password manager or the tool's encrypted vault."
related:
  ["gmail-send-as-alternatives-2027", "hosted-relay-vs-manual-setup", "spf-dkim-dmarc-explained-for-gmail-senders"]
---

Agencies can keep sending as client addresses from Gmail after January 2027, but not through Gmail's own "Send mail as": [Google removes it](https://support.google.com/mail/answer/17101213?hl=en) for non-Google addresses. The realistic routes are Google Workspace per client, the client's own webmail or app, or a tool that sends through each client's provider. What matters most is per-client DNS, ownership and credential hygiene.

## What changes for agencies?

If your team has one Gmail account with a dozen "Send mail as" entries for client domains, all non-Google entries stop working in January 2027. Forwarding into Gmail, Workspace addresses and Gmail-to-Gmail aliases are unchanged. See [which aliases survive](/guides/which-gmail-aliases-survive).

You have a scale problem a freelancer does not: many domains, many people, many credentials, and clients who expect their own address on the From line.

## Your options at agency scale

| Option                            | Fit                                      | Trade-off                                               |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------- |
| Workspace per client              | Clients who want a managed mailbox       | Paid per user per client; check Google's pricing page   |
| Client's webmail or app           | Occasional replies                       | Many logins, easy to miss threads                       |
| Desktop client with many accounts | Staff who like Thunderbird or Apple Mail | Credentials on each machine                             |
| Gmail plus a sending tool         | Teams that live in Gmail on desktop      | Relies on Gmail's page; desktop Chrome and Firefox only |
| Hosted relay                      | No API keys per client                   | Messages pass through a server we run                   |

Our [alternatives roundup](/blog/gmail-send-as-alternatives-2027) covers each in detail.

## When is Workspace per client the better choice?

Be honest with yourself. Choose Workspace per client if:

- The client has staff who send daily and need support.
- The client wants calendar, drive and admin controls.
- The client's compliance rules require a specific provider.
- You would rather not be responsible for their email path at all.

The agency then has no sending credentials to look after. Pricing is per user, so check Google's pricing page.

## How does Send As handle many addresses?

[Send As](/install) is an open-source (MIT) extension that adds a From picker to Gmail on desktop Chrome and Firefox. It sends through the client's own provider API (Resend, Postmark, SendGrid, Mailgun), through a relay Worker in a Cloudflare account, or through the optional hosted Send As relay. Credentials sit in a passphrase-encrypted vault in the browser; it uses no Gmail API and no Gmail scopes.

The planned price is $10 per send-as address per month with unlimited addresses, so ten client addresses would be ten units. Billing is not live and nothing can be bought, so there is no charge during the beta. See [pricing](/pricing) and the [hosted docs](/docs/hosted). Compare [hosted relay vs manual setup](/blog/hosted-relay-vs-manual-setup).

Its limits: no mobile apps, roughly 14 MB attachments via its own Attach files button, on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/send-as/) but not yet in the Chrome Web Store, and it is not affiliated with Google. Hosted sending is limited to verified domains owned by the signed-in user, so confirm each client domain is verified under the right account.

## DNS checks for each client domain

Run this for every client:

1. **Who controls DNS?** Get access, or a named contact who can add records quickly.
2. **One SPF record only.** Merge the sending provider's include into the existing record. Two records cause permanent errors.
3. **DKIM** published for the sending provider.
4. **DMARC** present, with a policy the client agrees to.
5. **Test** a message to an unrelated Gmail you own and open Show original to confirm all three pass.
6. **Record the result** in the client's file with the date.

Our [SPF, DKIM and DMARC explainer](/blog/spf-dkim-dmarc-explained-for-gmail-senders) helps with the reading. Remove old includes you no longer use to stay inside the 10-lookup limit.

## Ownership and credentials hygiene

- **The client owns the domain and provider account.** You hold delegated access.
- **Use scoped API keys** per client, never the client's main login.
- **One key per client**, labelled, so you can revoke one without touching others.
- **Store secrets in a password manager** or the extension's encrypted vault, never in spreadsheets or chat.
- **Offboarding plan:** when a client leaves, revoke the key, remove the address from your tool and tell them to remove your DNS records if they added any.
- **Do not reuse passwords** between clients.
- **Document who can send** as each address.

Remember Google's warning: tools replacing "Send as" often need credentials or OAuth tokens, which is a security and privacy risk. Ask any tool, including ours, what is stored where; see the [privacy model](/docs/privacy-model).

## A rollout order that limits risk

1. Pick one low-stakes client as a pilot and run it for two weeks.
2. Write down what went wrong, such as DNS delays or missing access.
3. Roll out to the next clients in batches of three or four.
4. Keep each client's old Gmail Send mail as entry until their new route has passed a test.
5. Tell staff which route each client uses, and who owns the credentials.

Doing it in batches means one bad DNS surprise does not stall every account at once.

## What to do next

Make a spreadsheet of clients, addresses, hosts and DNS owners. Sort clients into "Workspace", "client's own app" and "sending tool", then test one pilot client before January. For the extension route, start with the [setup guide](/docs/setup).
