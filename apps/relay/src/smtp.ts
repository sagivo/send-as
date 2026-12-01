import { Channel, MailError, getConnector, type ConnectFn } from "./net";

export interface SmtpConfig {
  host: string;
  port: number;
  security: "tls" | "starttls";
  username: string;
  password: string;
  /** Name announced in EHLO (the sender's domain). */
  clientName: string;
  timeoutMs?: number;
}

export interface SmtpEnvelope {
  from: string;
  recipients: string[];
  /** Complete RFC 5322 message with CRLF line endings. */
  raw: string;
}

export interface SmtpResult {
  accepted: string[];
  rejected: { email: string; reason: string }[];
}

interface Reply {
  code: number;
  lines: string[];
}

async function readReply(channel: Channel): Promise<Reply> {
  const lines: string[] = [];
  for (;;) {
    const line = await channel.readLine();
    const match = /^(\d{3})([ -]?)(.*)$/.exec(line);
    if (!match) throw new MailError("connect", "That doesn't look like an SMTP server (unexpected greeting).", false);
    lines.push(match[3]!);
    if (match[2] !== "-") return { code: Number(match[1]), lines };
  }
}

async function command(channel: Channel, line: string): Promise<Reply> {
  await channel.write(`${line}\r\n`);
  return readReply(channel);
}

function ok(reply: Reply, ...codes: number[]): boolean {
  return codes.includes(reply.code);
}

function fail(stage: "connect" | "tls" | "auth" | "send", reply: Reply, fallback: string): MailError {
  const detail = reply.lines.join(" ").slice(0, 200);
  return new MailError(stage, `${fallback} (server said: ${reply.code} ${detail})`, reply.code >= 500, reply.code);
}

const b64 = (text: string) => {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

/** Dot-stuffs the message and terminates DATA. */
function dataBody(raw: string): string {
  const normalized = raw.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
  return `${normalized}${normalized.endsWith("\r\n") ? "" : "\r\n"}.\r\n`;
}

/**
 * Opens an authenticated SMTP session and, when `envelope` is given, relays one
 * message. Without an envelope it only checks that the server accepts the login
 * (used to verify credentials during onboarding).
 */
export async function smtpSession(
  config: SmtpConfig,
  envelope?: SmtpEnvelope,
  connect: ConnectFn = getConnector(),
): Promise<SmtpResult> {
  const socket = await connect({
    hostname: config.host,
    port: config.port,
    tls: config.security === "tls" ? "on" : "starttls",
  });
  const channel = new Channel(socket, config.timeoutMs ?? 15_000, "connect");
  try {
    await channel.opened();
    const greeting = await readReply(channel);
    if (!ok(greeting, 220)) throw fail("connect", greeting, "The server refused the connection");

    let ehlo = await command(channel, `EHLO ${config.clientName}`);
    if (!ok(ehlo, 250)) throw fail("connect", ehlo, "The server rejected EHLO");

    if (config.security === "starttls") {
      channel.setStage("tls");
      if (!ehlo.lines.some((line) => /^STARTTLS\b/i.test(line))) {
        throw new MailError("tls", "The server doesn't offer STARTTLS on this port. Try port 465 with SSL/TLS.");
      }
      const start = await command(channel, "STARTTLS");
      if (!ok(start, 220)) throw fail("tls", start, "The server refused STARTTLS");
      channel.upgradeToTls();
      ehlo = await command(channel, `EHLO ${config.clientName}`);
      if (!ok(ehlo, 250)) throw fail("tls", ehlo, "The server rejected EHLO after STARTTLS");
    }

    channel.setStage("auth");
    const auth = ehlo.lines.find((line) => /^AUTH\b/i.test(line))?.toUpperCase() ?? "";
    if (!auth)
      throw new MailError(
        "auth",
        "The server doesn't offer login on this connection. Check the port and security setting.",
      );
    if (auth.includes("PLAIN")) {
      const reply = await command(channel, `AUTH PLAIN ${b64(`\0${config.username}\0${config.password}`)}`);
      if (!ok(reply, 235)) throw authError(reply);
    } else if (auth.includes("LOGIN")) {
      const user = await command(channel, "AUTH LOGIN");
      if (!ok(user, 334)) throw authError(user);
      const pass = await command(channel, b64(config.username));
      if (!ok(pass, 334)) throw authError(pass);
      const done = await command(channel, b64(config.password));
      if (!ok(done, 235)) throw authError(done);
    } else {
      throw new MailError("auth", "The server only supports login methods we don't (yet) support.");
    }

    const result: SmtpResult = { accepted: [], rejected: [] };
    if (envelope) {
      channel.setStage("send");
      const mail = await command(channel, `MAIL FROM:<${envelope.from}>`);
      if (!ok(mail, 250))
        throw fail("send", mail, "The server refused the sender address (is it allowed for this login?)");
      for (const recipient of envelope.recipients) {
        const rcpt = await command(channel, `RCPT TO:<${recipient}>`);
        if (ok(rcpt, 250, 251)) result.accepted.push(recipient);
        else result.rejected.push({ email: recipient, reason: `${rcpt.code} ${rcpt.lines.join(" ").slice(0, 120)}` });
      }
      if (!result.accepted.length) {
        throw new MailError(
          "send",
          `No recipient was accepted: ${result.rejected.map((r) => `${r.email} (${r.reason})`).join("; ")}`,
        );
      }
      const data = await command(channel, "DATA");
      if (!ok(data, 354)) throw fail("send", data, "The server refused the message");
      await channel.write(dataBody(envelope.raw));
      const sent = await readReply(channel);
      if (!ok(sent, 250)) throw fail("send", sent, "The server rejected the message");
    }

    // Best effort: the message is already accepted.
    await channel.write("QUIT\r\n").catch(() => {});
    return result;
  } finally {
    await channel.close();
  }
}

function authError(reply: Reply): MailError {
  if (reply.code === 535 || reply.code === 534 || reply.code === 530 || reply.code === 454) {
    return fail("auth", reply, "The server rejected the username or password");
  }
  return fail("auth", reply, "Login failed");
}
