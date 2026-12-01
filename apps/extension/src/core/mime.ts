/**
 * Builds an RFC 5322 / MIME message: multipart/alternative (text + HTML),
 * wrapped in multipart/mixed when there are attachments. Header injection is
 * prevented by rejecting CR/LF in every header value.
 */
export interface MimeAddress {
  email: string;
  name?: string;
}

export interface MimeAttachment {
  filename: string;
  contentType: string;
  /** Standard base64. */
  contentBase64: string;
}

export interface MimeInput {
  from: MimeAddress;
  to: string[];
  cc?: string[];
  /** Only for the copy filed in the sender's own Sent folder; never put on the wire. */
  bcc?: string[];
  subject: string;
  text: string;
  html: string;
  messageId: string;
  date?: Date;
  inReplyTo?: string;
  references?: string[];
  attachments?: MimeAttachment[];
}

const CRLF = "\r\n";
const EMAIL_RE = /^[\x21-\x7e]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value) && !/[<>(),;:\\"[\]\s]/.test(value);
}

/** Header values must be single-line. */
export function safeHeader(value: string): string {
  if (/[\r\n\0]/.test(value)) throw new Error("Invalid header value");
  return value;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** RFC 2047 encoded-word(s) for non-ASCII header text, split at character boundaries. */
export function encodeWords(text: string): string {
  safeHeader(text);
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words: string[] = [];
  let chunk = "";
  for (const char of text) {
    if (new TextEncoder().encode(chunk + char).length > 36) {
      words.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${utf8ToBase64(word)}?=`).join(" ");
}

export function formatAddress({ email, name }: MimeAddress): string {
  safeHeader(email);
  if (!name) return email;
  const display = /^[\w ]+$/.test(name)
    ? name
    : /^[\x20-\x7e]*$/.test(name)
      ? `"${name.replace(/(["\\])/g, "\\$1")}"`
      : encodeWords(name);
  return `${display} <${email}>`;
}

function wrap76(base64: string): string {
  return base64.match(/.{1,76}/g)?.join(CRLF) ?? "";
}

function part(contentType: string, body: string, extra: string[] = []): string {
  return [
    `Content-Type: ${contentType}`,
    "Content-Transfer-Encoding: base64",
    ...extra,
    "",
    wrap76(utf8ToBase64(body)),
  ].join(CRLF);
}

function boundary(): string {
  return `=_sab_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function buildMessage(input: MimeInput): string {
  const alt = boundary();
  const headers = [
    `From: ${formatAddress(input.from)}`,
    `To: ${input.to.length ? input.to.map(safeHeader).join(", ") : "undisclosed-recipients:;"}`,
    ...(input.cc?.length ? [`Cc: ${input.cc.map(safeHeader).join(", ")}`] : []),
    ...(input.bcc?.length ? [`Bcc: ${input.bcc.map(safeHeader).join(", ")}`] : []),
    `Subject: ${encodeWords(input.subject)}`,
    `Date: ${(input.date ?? new Date()).toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${safeHeader(input.messageId)}`,
    ...(input.inReplyTo ? [`In-Reply-To: ${safeHeader(input.inReplyTo)}`] : []),
    ...(input.references?.length ? [`References: ${input.references.map(safeHeader).join(" ")}`] : []),
    "MIME-Version: 1.0",
  ];

  const alternative = [
    `--${alt}`,
    part('text/plain; charset="UTF-8"', input.text),
    `--${alt}`,
    part('text/html; charset="UTF-8"', input.html),
    `--${alt}--`,
  ].join(CRLF);

  if (!input.attachments?.length) {
    return [...headers, `Content-Type: multipart/alternative; boundary="${alt}"`, "", alternative, ""].join(CRLF);
  }

  const mixed = boundary();
  const attachmentParts = input.attachments.map((file) => {
    const name = encodeWords(file.filename.replace(/[\r\n"]/g, "_"));
    return [
      `--${mixed}`,
      `Content-Type: ${safeHeader(file.contentType)}; name="${name}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${name}"`,
      "",
      wrap76(file.contentBase64.replace(/\s+/g, "")),
    ].join(CRLF);
  });
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    alternative,
    ...attachmentParts,
    `--${mixed}--`,
    "",
  ].join(CRLF);
}

/** Message-ID in the sender's own domain, so it aligns with their DKIM/SPF domain. */
export function newMessageId(domain: string): string {
  return `<${crypto.randomUUID()}@${domain}>`;
}
