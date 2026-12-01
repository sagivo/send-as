import { Channel, MailError, getConnector, type ConnectFn } from "./net";

export interface ImapConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  timeoutMs?: number;
}

const quote = (value: string) => {
  if (/[\r\n\0]/.test(value)) throw new MailError("copy", "Invalid characters in IMAP credentials.");
  return `"${value.replace(/(["\\])/g, "\\$1")}"`;
};

async function untilTagged(
  channel: Channel,
  tag: string,
): Promise<{ status: string; text: string; untagged: string[] }> {
  const untagged: string[] = [];
  for (;;) {
    const line = await channel.readLine();
    if (line.startsWith(`${tag} `)) {
      const [, status = "", ...rest] = line.split(" ");
      return { status, text: rest.join(" "), untagged };
    }
    untagged.push(line);
  }
}

/** Finds the mailbox flagged \Sent (localized names), falling back to Gmail's English name. */
export function parseSentMailbox(untagged: string[]): string {
  for (const line of untagged) {
    const match = /^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (.+)$/.exec(line);
    if (match && /\\Sent\b/i.test(match[1]!)) return match[2]!.replace(/^"(.*)"$/, "$1").replace(/\\(["\\])/g, "$1");
  }
  return "[Gmail]/Sent Mail";
}

/** Logs in and returns the Sent mailbox name without writing anything (credential check). */
export async function imapCheck(config: ImapConfig, connect: ConnectFn = getConnector()): Promise<string> {
  return imapSession(config, undefined, connect);
}

/** Files `raw` into the Sent mailbox (marked read) via IMAP APPEND. */
export async function imapAppendSent(
  config: ImapConfig,
  raw: string,
  connect: ConnectFn = getConnector(),
): Promise<void> {
  await imapSession(config, raw, connect);
}

async function imapSession(config: ImapConfig, raw: string | undefined, connect: ConnectFn): Promise<string> {
  const socket = await connect({ hostname: config.host, port: config.port, tls: "on" });
  const channel = new Channel(socket, config.timeoutMs ?? 20_000, "connect");
  try {
    await channel.opened();
    const greeting = await channel.readLine();
    if (!/^\* (OK|PREAUTH)/i.test(greeting)) throw new MailError("connect", "That doesn't look like an IMAP server.");

    channel.setStage("auth");
    await channel.write(`a1 LOGIN ${quote(config.username)} ${quote(config.password.replace(/\s+/g, ""))}\r\n`);
    const login = await untilTagged(channel, "a1");
    if (login.status !== "OK") {
      throw new MailError("auth", "Gmail rejected the app password. Create a new app password and try again.", true);
    }

    channel.setStage("copy");
    await channel.write('a2 LIST (SPECIAL-USE) "" "*"\r\n');
    const list = await untilTagged(channel, "a2");
    const mailbox = parseSentMailbox(list.untagged);

    if (raw !== undefined) {
      const bytes = new TextEncoder().encode(raw);
      await channel.write(`a3 APPEND ${quote(mailbox)} (\\Seen) {${bytes.byteLength}}\r\n`);
      const continuation = await channel.readLine();
      if (!continuation.startsWith("+")) {
        throw new MailError("copy", `Gmail refused to store the message: ${continuation.slice(0, 120)}`);
      }
      await channel.write(bytes);
      await channel.write("\r\n");
      const append = await untilTagged(channel, "a3");
      if (append.status !== "OK")
        throw new MailError("copy", `Gmail refused to store the message: ${append.text.slice(0, 120)}`);
    }
    await channel.write("a4 LOGOUT\r\n").catch(() => {});
    return mailbox;
  } finally {
    await channel.close();
  }
}
