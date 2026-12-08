# Chrome Web Store listing

**Name:** Send As: send from your own address in Gmail
**Category:** Communication
**Language:** English

## Summary (max 132 characters)

Keep sending from you@yourbiz.com in Gmail after Google removes "Send mail as". Adds a From picker to compose.

## Single purpose

Adds a "From" picker to Gmail's compose window so the user can send a message from their own custom-domain address.

## Detailed description

In January 2027 Google removes Gmail's "Send mail as" for addresses it doesn't host. Send As puts a From picker back in Gmail's compose window.

**How it works**

1. Sign in at getsendas.com with Google, choose the addresses you send from, subscribe and verify your domain (the site shows the DNS records and checks them).
2. Install this extension, click its icon and log in with the same Google account.
3. Your addresses appear in a From picker above the recipients in every new message, reply and forward.

**What it does**
• From picker in new messages, replies and forwards. Replies use the address the conversation was sent to and stay in the same thread.
• An "Attach files" button in the picker bar for attachments (about 14 MB).
• Keeps a copy of what you send in Gmail.
• "Send with Gmail instead" is always one click away. With the Gmail address selected, Gmail behaves exactly as before.

**Prefer to run it yourself?** Manual setup is free: send through your own email provider's API (Resend, Postmark, SendGrid, Mailgun) or a small relay you deploy to your own Cloudflare account for SMTP hosts. With manual setup nothing goes through Send As at all, and your keys are encrypted in your browser with a passphrase you choose.

**Privacy**
• No Gmail API and no access to your mailbox. Google sign-in asks only for your email address (openid email), and only if you use the Send As relay.
• The Send As relay forwards your message to our email provider and stores no message content and no logs.
• No analytics, no tracking, no ads.

**Pricing:** the Send As relay is $10 per send-as address per month, for as many addresses as you need. Manual setup with your own provider or relay is free.

**Limits:** Gmail's own paperclip attachments and pasted images can't be read, so the extension refuses and offers to send with Gmail instead. Not supported: the Gmail mobile apps, scheduled send, undo send, Outlook.com/Hotmail.

## Links

- Website: https://getsendas.com
- Support: https://getsendas.com/help (support@getsendas.com)
- Privacy policy: https://getsendas.com/privacy

## Test instructions for reviewers

1. Install the extension, open Gmail (mail.google.com) and start a new message. The Send As picker appears above the recipients with "Gmail address (default)" selected and a note "Add a sending address to use this picker." With the Gmail address selected, Gmail's own Send works exactly as before.
2. Sending from a custom address needs a sending service the user owns (their own email provider API key or relay Worker) or a Send As relay account (Google login in the toolbar popup, addresses managed on https://getsendas.com/app). Without one the extension does nothing beyond showing the picker.
3. The toolbar popup offers "Sign in with Google" (optional `identity` permission, scopes `openid email` only) and "Set it up manually" (Advanced settings: passphrase vault and the user's own provider; a connection test runs before an address is saved).

A working test account on the Send As relay can be provided on request: support@getsendas.com.
