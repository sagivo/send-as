import type { ConnectFn, SocketLike } from "../src/net";

const enc = new TextEncoder();
const dec = new TextDecoder();

interface Duplex {
  socket: SocketLike;
  send(text: string): void;
  onClient(handler: (chunk: string) => void): void;
}

function duplex(extra: Partial<SocketLike> = {}): Duplex {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let handler: (chunk: string) => void = () => {};
  const readable = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  const writable = new WritableStream<Uint8Array>({ write: (chunk) => handler(dec.decode(chunk)) });
  return {
    socket: { readable, writable, close: () => {}, ...extra },
    send: (text) => controller.enqueue(enc.encode(text)),
    onClient: (next) => void (handler = next),
  };
}

export interface FakeSmtpOptions {
  user?: string;
  pass?: string;
  /** Advertise STARTTLS and only advertise AUTH after it. */
  starttls?: boolean;
  authLine?: string;
  rejectRcpt?: (email: string) => boolean;
  greeting?: string;
}

/** Minimal in-memory SMTP server speaking the real wire protocol. */
export class FakeSmtp {
  transcript: string[] = [];
  messages: { from: string; rcpts: string[]; data: string }[] = [];
  connections = 0;
  tls = false;

  constructor(private options: FakeSmtpOptions = {}) {}

  connect: ConnectFn = async (target) => {
    this.connections++;
    this.tls = target.tls === "on";
    const d = duplex({
      opened: Promise.resolve(),
      startTls: () => {
        this.tls = true;
        return d.socket;
      },
    });
    let buffer = "";
    let inData = false;
    let data = "";
    let from = "";
    let rcpts: string[] = [];
    let authStep: "user" | "pass" | null = null;
    let authUser = "";
    const { user = "me@biz.com", pass = "secret" } = this.options;
    const b64 = (text: string) => btoa(text);

    const reply = (text: string) => d.send(text);
    d.onClient((chunk) => {
      buffer += chunk;
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data = buffer.slice(0, end + 2);
          buffer = buffer.slice(end + 5);
          inData = false;
          this.messages.push({ from, rcpts, data: data.replace(/^\.\./gm, ".") });
          reply("250 2.0.0 queued\r\n");
          continue;
        }
        const newline = buffer.indexOf("\r\n");
        if (newline < 0) return;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        this.transcript.push(line.startsWith("AUTH") || authStep ? "<auth redacted>" : line);

        if (authStep === "user") {
          authUser = atob(line);
          authStep = "pass";
          reply(`334 ${b64("Password:")}\r\n`);
        } else if (authStep === "pass") {
          authStep = null;
          reply(authUser === user && atob(line) === pass ? "235 2.7.0 ok\r\n" : "535 5.7.8 bad credentials\r\n");
        } else if (/^EHLO /i.test(line)) {
          const secure = this.tls || !this.options.starttls;
          reply(
            `250-fake.smtp\r\n${this.options.starttls && !this.tls ? "250-STARTTLS\r\n" : ""}${secure ? `250-${this.options.authLine ?? "AUTH PLAIN LOGIN"}\r\n` : ""}250 8BITMIME\r\n`,
          );
        } else if (/^STARTTLS/i.test(line)) reply("220 go ahead\r\n");
        else if (/^AUTH PLAIN /i.test(line)) {
          const [, u, p] = atob(line.slice(11)).split("\0");
          reply(u === user && p === pass ? "235 2.7.0 ok\r\n" : "535 5.7.8 bad credentials\r\n");
        } else if (/^AUTH LOGIN/i.test(line)) {
          authStep = "user";
          reply(`334 ${b64("Username:")}\r\n`);
        } else if (/^MAIL FROM:/i.test(line)) {
          from = /<(.*)>/.exec(line)![1]!;
          rcpts = [];
          reply("250 ok\r\n");
        } else if (/^RCPT TO:/i.test(line)) {
          const email = /<(.*)>/.exec(line)![1]!;
          if (this.options.rejectRcpt?.(email)) reply("550 5.1.1 no such user\r\n");
          else {
            rcpts.push(email);
            reply("250 ok\r\n");
          }
        } else if (/^DATA/i.test(line)) {
          inData = true;
          reply("354 end with <CRLF>.<CRLF>\r\n");
        } else if (/^QUIT/i.test(line)) reply("221 bye\r\n");
        else reply("500 unknown\r\n");
      }
    });
    queueMicrotask(() => reply(this.options.greeting ?? "220 fake.smtp ESMTP\r\n"));
    return d.socket;
  };
}

/** Minimal IMAP server: LOGIN, LIST (special-use), APPEND, LOGOUT. */
export class FakeImap {
  appended: { mailbox: string; flags: string; data: string }[] = [];
  constructor(private options: { pass?: string; sentName?: string } = {}) {}

  connect: ConnectFn = async () => {
    const d = duplex({ opened: Promise.resolve() });
    let buffer = "";
    let literal: { tag: string; mailbox: string; flags: string; size: number } | null = null;
    d.onClient((chunk) => {
      buffer += chunk;
      for (;;) {
        if (literal) {
          const bytes = enc.encode(buffer);
          if (bytes.length < literal.size + 2) return;
          this.appended.push({
            mailbox: literal.mailbox,
            flags: literal.flags,
            data: dec.decode(bytes.slice(0, literal.size)),
          });
          buffer = "";
          d.send(`${literal.tag} OK APPEND completed\r\n`);
          literal = null;
          return;
        }
        const newline = buffer.indexOf("\r\n");
        if (newline < 0) return;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 2);
        const [tag = "", cmd = "", ...rest] = line.split(" ");
        if (cmd === "LOGIN") {
          const ok = rest[1] === `"${this.options.pass ?? "abcdabcdabcdabcd"}"`;
          d.send(ok ? `${tag} OK logged in\r\n` : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`);
        } else if (cmd === "LIST") {
          d.send(
            `* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\HasNoChildren \\Sent) "/" "${this.options.sentName ?? "[Gmail]/Sent Mail"}"\r\n${tag} OK done\r\n`,
          );
        } else if (cmd === "APPEND") {
          const match = /^"(.*)" \((.*)\) \{(\d+)\}$/.exec(rest.join(" "));
          literal = { tag, mailbox: match![1]!, flags: match![2]!, size: Number(match![3]) };
          d.send("+ Ready for literal data\r\n");
        } else if (cmd === "LOGOUT") d.send(`* BYE\r\n${tag} OK bye\r\n`);
      }
    });
    queueMicrotask(() => d.send("* OK Gimap ready\r\n"));
    return d.socket;
  };
}
