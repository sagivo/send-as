import { errorFrom, request, TransportError, type FetchFn, type SendContext, type Transport } from "./types";

const named = (a: { name: string; email: string }) =>
  a.name ? `${a.name.replace(/["\r\n]/g, "")} <${a.email}>` : a.email;

function threadHeaders(m: SendContext["message"]): Record<string, string> {
  return {
    ...(m.inReplyTo ? { "In-Reply-To": m.inReplyTo } : {}),
    ...(m.references?.length ? { References: m.references.join(" ") } : {}),
  };
}

const unique = (list: string[], exclude: string[] = []) => {
  const seen = new Set(exclude.map((e) => e.toLowerCase()));
  return list.filter((e) => (seen.has(e.toLowerCase()) ? false : (seen.add(e.toLowerCase()), true)));
};

// ---- Resend ----------------------------------------------------------------
export const resend: Transport = {
  label: "Resend (API key)",
  origins: () => ["https://api.resend.com/*"],
  async send({ message, secret, fetch }) {
    const response = await request(fetch, "Resend", "https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: named(message.from),
        to: message.to.length ? message.to : undefined,
        cc: message.cc.length ? message.cc : undefined,
        bcc: message.bcc.length ? message.bcc : undefined,
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: threadHeaders(message),
        attachments: message.attachments?.length
          ? message.attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 }))
          : undefined,
      }),
    });
    if (!response.ok) throw await errorFrom(response, "Resend");
  },
  async verify(_sender, secret, fetchFn) {
    const response = await request(fetchFn, "Resend", "https://api.resend.com/domains", {
      headers: { authorization: `Bearer ${secret}` },
    });
    if (response.ok) return "Resend accepted the API key.";
    const body = (await response.json().catch(() => ({}))) as { name?: string };
    // Sending-only keys can't list domains but are valid for sending.
    if (response.status === 401 && body.name === "restricted_api_key")
      return "Resend accepted the API key (sending access).";
    throw await errorFrom(response, "Resend");
  },
};

// ---- Postmark --------------------------------------------------------------
export const postmark: Transport = {
  label: "Postmark (server token)",
  origins: () => ["https://api.postmarkapp.com/*"],
  async send({ message, secret, fetch }) {
    const headers = threadHeaders(message);
    const response = await request(fetch, "Postmark", "https://api.postmarkapp.com/email", {
      method: "POST",
      headers: { "x-postmark-server-token": secret, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        From: named(message.from),
        To: message.to.join(","),
        Cc: message.cc.join(",") || undefined,
        Bcc: message.bcc.join(",") || undefined,
        Subject: message.subject,
        HtmlBody: message.html,
        TextBody: message.text,
        Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })),
        Attachments: message.attachments?.length
          ? message.attachments.map((a) => ({ Name: a.filename, Content: a.contentBase64, ContentType: a.contentType }))
          : undefined,
        MessageStream: "outbound",
      }),
    });
    if (!response.ok) throw await errorFrom(response, "Postmark");
  },
  async verify(_sender, secret, fetchFn) {
    const response = await request(fetchFn, "Postmark", "https://api.postmarkapp.com/server", {
      headers: { "x-postmark-server-token": secret, accept: "application/json" },
    });
    if (!response.ok) throw await errorFrom(response, "Postmark");
    return "Postmark accepted the server token.";
  },
};

// ---- SendGrid --------------------------------------------------------------
export const sendgrid: Transport = {
  label: "SendGrid (API key)",
  origins: () => ["https://api.sendgrid.com/*"],
  async send({ message, secret, fetch }) {
    const to = unique(message.to);
    const cc = unique(message.cc, to);
    const bcc = unique(message.bcc, [...to, ...cc]);
    const personalization = {
      ...(to.length ? { to: to.map((email) => ({ email })) } : {}),
      ...(cc.length ? { cc: cc.map((email) => ({ email })) } : {}),
      ...(bcc.length ? { bcc: bcc.map((email) => ({ email })) } : {}),
    };
    // SendGrid requires a "to" in the personalization: promote the first bcc.
    if (!personalization.to && personalization.bcc) {
      personalization.to = [personalization.bcc[0]!];
      personalization.bcc = personalization.bcc.slice(1);
      if (!personalization.bcc.length) delete (personalization as { bcc?: unknown }).bcc;
    }
    const response = await request(fetch, "SendGrid", "https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        personalizations: [personalization],
        from: { email: message.from.email, ...(message.from.name ? { name: message.from.name } : {}) },
        subject: message.subject,
        content: [
          { type: "text/plain", value: message.text || " " },
          { type: "text/html", value: message.html || "<p></p>" },
        ],
        headers: threadHeaders(message),
        attachments: message.attachments?.length
          ? message.attachments.map((a) => ({
              content: a.contentBase64,
              filename: a.filename,
              type: a.contentType,
              disposition: "attachment",
            }))
          : undefined,
      }),
    });
    if (!response.ok) throw await errorFrom(response, "SendGrid");
  },
  async verify(_sender, secret, fetchFn) {
    const response = await request(fetchFn, "SendGrid", "https://api.sendgrid.com/v3/scopes", {
      headers: { authorization: `Bearer ${secret}` },
    });
    if (!response.ok) throw await errorFrom(response, "SendGrid");
    const body = (await response.json()) as { scopes?: string[] };
    if (body.scopes && !body.scopes.some((scope) => scope === "mail.send")) {
      throw new TransportError(
        "This SendGrid key can't send mail. Create a key with the “Mail Send” permission.",
        false,
        "auth",
      );
    }
    return "SendGrid accepted the API key.";
  },
};

// ---- Mailgun (raw MIME) ------------------------------------------------------
const mailgunBase = (region: "us" | "eu") =>
  region === "eu" ? "https://api.eu.mailgun.net" : "https://api.mailgun.net";

export const mailgun: Transport = {
  label: "Mailgun (API key)",
  origins: ({ transport }) => (transport.kind === "mailgun" ? [`${mailgunBase(transport.region)}/*`] : []),
  async send({ sender, secret, raw, recipients, fetch }) {
    if (sender.transport.kind !== "mailgun") throw new TransportError("Wrong transport.");
    const form = new FormData();
    for (const recipient of recipients) form.append("to", recipient);
    form.append("message", new Blob([raw], { type: "message/rfc822" }), "message.mime");
    const response = await request(
      fetch,
      "Mailgun",
      `${mailgunBase(sender.transport.region)}/v3/${encodeURIComponent(sender.transport.domain)}/messages.mime`,
      {
        method: "POST",
        headers: { authorization: `Basic ${btoa(`api:${secret}`)}` },
        body: form,
      },
    );
    if (!response.ok) throw await errorFrom(response, "Mailgun");
  },
  async verify(sender, secret, fetchFn: FetchFn) {
    if (sender.transport.kind !== "mailgun") throw new TransportError("Wrong transport.");
    const response = await request(
      fetchFn,
      "Mailgun",
      `${mailgunBase(sender.transport.region)}/v3/domains/${encodeURIComponent(sender.transport.domain)}`,
      {
        headers: { authorization: `Basic ${btoa(`api:${secret}`)}` },
      },
    );
    if (response.status === 404)
      throw new TransportError(
        "Mailgun doesn't know that sending domain (check the domain and region).",
        false,
        "auth",
      );
    if (!response.ok) throw await errorFrom(response, "Mailgun");
    return "Mailgun accepted the API key and domain.";
  },
};
