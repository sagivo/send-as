import { brand } from "@fast/shared";
import type { EmailContent } from "../lib/email";

/**
 * Transactional email templates. Table-based, inline-styled HTML renders
 * consistently across Gmail, Outlook and Apple Mail. Every email ships a
 * plain-text part as well (better deliverability, accessible).
 */

const BRAND_COLOR = "#4f46e5";

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const firstName = (name: string) => escape(name.trim().split(/\s+/)[0] || "there");

function layout({ preview, body }: { preview: string; body: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escape(brand.name)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;">
<tr><td align="center" style="padding:40px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
<tr><td style="padding:0 8px 24px;font:700 20px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
<span style="display:inline-block;width:28px;height:28px;border-radius:8px;background:${BRAND_COLOR};vertical-align:middle;margin-right:8px;"></span><span style="vertical-align:middle;">${escape(brand.name)}</span>
</td></tr>
<tr><td style="background:#ffffff;border-radius:16px;padding:40px 32px;border:1px solid #e4e4e7;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#3f3f46;">
${body}
</td></tr>
<tr><td style="padding:24px 8px 0;font:13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#71717a;text-align:center;">
${escape(brand.company)} · Questions? Just reply to this email.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function button(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0;"><tr><td style="border-radius:10px;background:${BRAND_COLOR};">
<a href="${url}" style="display:inline-block;padding:14px 28px;font:600 16px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;text-decoration:none;border-radius:10px;">${label}</a>
</td></tr></table>`;
}

const heading = (text: string) =>
  `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#18181b;font-weight:700;">${text}</h1>`;

const fallbackLink = (url: string) =>
  `<p style="margin:0;font-size:13px;color:#71717a;">If the button doesn't work, paste this link into your browser:<br><a href="${url}" style="color:${BRAND_COLOR};word-break:break-all;">${url}</a></p>`;

export function verifyEmail({ name, url }: { name: string; url: string }): EmailContent {
  return {
    subject: `Confirm your email for ${brand.name}`,
    html: layout({
      preview: "One click to confirm your email address.",
      body: `${heading(`Welcome, ${firstName(name)}!`)}
<p style="margin:0;">Please confirm your email address so we can keep your account secure.</p>
${button(url, "Confirm email")}
<p style="margin:0 0 24px;font-size:14px;color:#71717a;">This link expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
${fallbackLink(url)}`,
    }),
    text: `Welcome to ${brand.name}!\n\nConfirm your email address:\n${url}\n\nThis link expires in 24 hours. If you didn't create an account, ignore this email.`,
  };
}

export function resetPasswordEmail({ name, url }: { name: string; url: string }): EmailContent {
  return {
    subject: `Reset your ${brand.name} password`,
    html: layout({
      preview: "Use this link to choose a new password.",
      body: `${heading("Reset your password")}
<p style="margin:0;">Hi ${firstName(name)}, we received a request to reset your password. Click below to choose a new one.</p>
${button(url, "Choose a new password")}
<p style="margin:0 0 24px;font-size:14px;color:#71717a;">This link expires in 1 hour. If you didn't request this, you can ignore this email — your password won't change.</p>
${fallbackLink(url)}`,
    }),
    text: `Hi ${name},\n\nReset your ${brand.name} password:\n${url}\n\nThis link expires in 1 hour. If you didn't request this, ignore this email.`,
  };
}

export function welcomeEmail({ name, appUrl }: { name: string; appUrl: string }): EmailContent {
  const url = `${appUrl}/dashboard`;
  return {
    subject: `You're in — welcome to ${brand.name}`,
    html: layout({
      preview: `Your ${brand.name} account is ready.`,
      body: `${heading(`You're all set, ${firstName(name)} 🎉`)}
<p style="margin:0;">Thanks for joining ${escape(brand.name)}. Your account is ready — jump into your dashboard to get started.</p>
${button(url, "Open dashboard")}
<p style="margin:0;font-size:14px;color:#71717a;">Have feedback or need a hand? Reply to this email — a real human reads every message.</p>`,
    }),
    text: `You're all set, ${name}!\n\nThanks for joining ${brand.name}. Open your dashboard:\n${url}\n\nReply to this email anytime.`,
  };
}
