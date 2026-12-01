# Chrome Web Store listing

**Name:** SendAs Bridge: send from your own address in Gmail
**Category:** Productivity
**Language:** English

## Summary (max 132 characters)

Keep sending from you@yourbiz.com in Gmail after Google removes "Send mail as". Open source; mail never touches our servers.

## Single purpose

Adds a "From" picker to Gmail's compose window so the user can send a message from their own custom-domain address through their own email provider.

## Detailed description

In January 2027 Google removes Gmail's "Send mail as" for addresses it doesn't host. SendAs Bridge puts it back, without handing your mail to anyone new.

**What it does**
• Adds a From picker above the recipients in every new message, reply and forward.
• Replies stay in the same conversation (it reads the original's Message-ID from your own Gmail session).
• An "Attach files" button in the picker bar for attachments.
• Replies automatically use the address the conversation was sent to.
• Sends straight from your browser to your own provider, or through a small relay you deploy to your own Cloudflare account for SMTP-only hosts (cPanel, GoDaddy, most hosting).
• Keeps a copy: a BCC to your Gmail plus a one-time filter, or IMAP save into Sent through your own relay.
• Checks your SPF, DKIM and DMARC records during setup so your mail lands in inboxes.
• "Send with Gmail instead" is always one click away.

**Private by design**
• No SendAs Bridge server exists. Your messages and credentials never pass through us.
• No Google sign-in or Gmail API: we don't ask for access to your mailbox.
• API keys and secrets are encrypted in your browser with a passphrase you choose.
• No analytics, no tracking, no ads.
• 100% open source (MIT): https://github.com/sagivo/sendas-bridge

**Pricing:** $5 per send-as address per month, for as many addresses as you need. Billing isn't live yet: every feature works during the beta. The licence is a key checked inside the extension (no account, no tracking). The source is MIT-licensed.

**Works with** any provider with an HTTPS email API (Resend, Postmark, SendGrid, Mailgun) and any SMTP server via your own relay. Incoming mail keeps working through your usual forwarding.

**Limits:** attach files with the extension's own "Attach files" button (about 14 MB). Gmail's own paperclip files and pasted images can't be read, so the extension refuses and offers to send with Gmail instead. Not supported: the Gmail mobile apps, scheduled send, undo send, Outlook.com/Hotmail (needs OAuth).

## Links

- Website: https://sendas-bridge-web.pages.dev
- Support: https://github.com/sagivo/sendas-bridge/issues
- Privacy policy: https://sendas-bridge-web.pages.dev/privacy

## Test instructions for reviewers

The extension only acts when a non-Gmail From address is selected, which needs a configured sending service. To exercise the UI without sending real mail: install, open the Settings page (opens automatically), create a passphrase, add an address with provider "Resend" and any placeholder key, then open Gmail, start a new message and confirm the From picker appears above the recipients. Choosing "Gmail address (default)" leaves Gmail's behaviour untouched. A fully working test account can be provided on request.
