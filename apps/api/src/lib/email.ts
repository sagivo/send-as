import { brand } from "@fast/shared";

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Sends a transactional email through Cloudflare Email Service.
 * Locally, Wrangler simulates the binding; we also print the text body so
 * verification / reset links are one click away in your terminal.
 */
export async function sendEmail(
  env: Pick<CloudflareBindings, "EMAIL" | "EMAIL_FROM" | "APP_URL">,
  { to, subject, html, text }: EmailContent & { to: string },
): Promise<void> {
  const isLocal = new URL(env.APP_URL).hostname === "localhost";
  if (isLocal) {
    console.log(`\n✉️  Email to ${to}: ${subject}\n${"-".repeat(60)}\n${text}\n${"-".repeat(60)}\n`);
  }
  try {
    await env.EMAIL.send({
      to,
      from: { email: env.EMAIL_FROM, name: brand.name },
      replyTo: brand.supportEmail,
      subject,
      html,
      text,
    });
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    // E_SENDER_NOT_VERIFIED means the sending domain isn't onboarded yet:
    // Dashboard → Compute → Email Service → Email Sending → Onboard Domain.
    if (isLocal) console.warn(`[email] not delivered (${code ?? "error"}): ${message}`);
    else throw error;
  }
}
