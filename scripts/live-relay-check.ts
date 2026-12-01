#!/usr/bin/env bun
/**
 * End-to-end check of a RUNNING relay against a real SMTP + IMAP server
 * (a throwaway Ethereal account: https://ethereal.email, free, no sign-up).
 *
 *   bun scripts/live-relay-check.ts --relay http://127.0.0.1:8788 --secret <RELAY_SECRET> \
 *       --user <ethereal user> --pass <ethereal pass> [--from demo@sendasbridge.example] [--imap-host imap.ethereal.email]
 *
 * Defaults read ~/.config/sendas-bridge/{local-relay,ethereal}.json. Steps:
 *   1. /v1/info and /v1/verify (SMTP login + IMAP login)
 *   2. /v1/send a MIME message (attachment included) from a custom From address to the account
 *   3. log in over IMAP and confirm it arrived with the right From / Reply-friendly headers
 *   4. /v1/append the same message (with a Bcc line) and confirm it landed in the Sent folder
 * Nothing is written to the repository; credentials never leave your machine except to the servers above.
 */
import { homedir } from "node:os";
import tls from "node:tls";
import { buildMessage } from "../apps/extension/src/core/mime";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const readJson = async (path: string) => {
  const file = Bun.file(path.replace("~", homedir()));
  return (await file.exists()) ? ((await file.json()) as Record<string, any>) : {};
};
const local = await readJson("~/.config/sendas-bridge/local-relay.json");
const ethereal = await readJson("~/.config/sendas-bridge/ethereal.json");

const relay = (flag("relay") ?? local.url ?? "").replace(/\/$/, "");
const secret = flag("secret") ?? local.relay_secret;
const user = flag("user") ?? ethereal.user;
const pass = flag("pass") ?? ethereal.pass;
const from = flag("from") ?? "demo@sendasbridge.example";
const imapHost = flag("imap-host") ?? "imap.ethereal.email";
if (!relay || !secret || !user || !pass)
  throw new Error("Need --relay, --secret, --user and --pass (or the ~/.config/sendas-bridge/*.json files)");

let failures = 0;
const check = (ok: boolean, label: string, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

async function api(path: string, body?: unknown) {
  const response = await fetch(`${relay}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json()) as Record<string, any> };
}

// --- minimal IMAP client (read-only) ---------------------------------------------------
class Imap {
  private buffer = "";
  private waiters: (() => void)[] = [];
  private constructor(private socket: tls.TLSSocket) {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      this.waiters.splice(0).forEach((wake) => wake());
    });
  }
  static async connect(host: string) {
    const socket = tls.connect({ host, port: 993, servername: host });
    await new Promise<void>((resolve, reject) => socket.once("secureConnect", resolve).once("error", reject));
    const client = new Imap(socket);
    await client.until(/^\* (OK|PREAUTH)/m);
    return client;
  }
  private async until(pattern: RegExp, timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    while (!pattern.test(this.buffer)) {
      if (Date.now() > deadline) throw new Error(`IMAP timeout waiting for ${pattern}`);
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        setTimeout(resolve, 500);
      });
    }
  }
  private n = 0;
  async cmd(text: string): Promise<string> {
    const tag = `t${++this.n}`;
    this.buffer = "";
    this.socket.write(`${tag} ${text}\r\n`);
    await this.until(new RegExp(`^${tag} (OK|NO|BAD)`, "m"));
    const out = this.buffer;
    if (!new RegExp(`^${tag} OK`, "m").test(out))
      throw new Error(`IMAP ${text.split(" ")[0]} failed: ${out.split("\n").at(-2)}`);
    return out;
  }
  close() {
    this.socket.destroy();
  }
}

/** Header block of every message in `mailbox` that contains `token` (waits for delivery). */
async function findMessage(client: Imap, mailbox: string, token: string, waitMs = 30_000): Promise<string | null> {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    await client.cmd(`SELECT "${mailbox}"`);
    const found = (await client.cmd(`SEARCH TEXT "${token}"`)).match(/^\* SEARCH ?([\d ]*)$/m)?.[1]?.trim();
    const id = found?.split(" ").at(-1);
    if (id) return client.cmd(`FETCH ${id} (BODY.PEEK[HEADER])`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

// --- run -------------------------------------------------------------------------------
console.log(`Relay ${relay}  ·  account ${user}\n`);
const info = await api("/v1/info");
check(
  info.status === 200 && info.json.from?.includes(from),
  "/v1/info lists the allowed From address",
  JSON.stringify(info.json.from),
);
check(!JSON.stringify(info.json).includes(pass), "/v1/info never contains the SMTP password");
const wrong = await fetch(`${relay}/v1/info`, { headers: { authorization: "Bearer wrong" } });
check(wrong.status === 401, "a wrong secret is rejected", String(wrong.status));

const verify = await api("/v1/verify", {});
check(verify.json.smtp?.ok === true, "SMTP login works", verify.json.smtp?.message ?? "");
check(verify.json.imap?.ok === true, "IMAP login works", verify.json.imap?.message ?? verify.json.imap?.mailbox ?? "");

const token = `SABCHECK${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
const messageId = `<${crypto.randomUUID()}@sendasbridge.example>`;
const mime = {
  from: { email: from, name: "Sam Ó'Brien (SendAs Bridge test)" },
  to: [user],
  subject: `Héllo from a custom address ${token}`,
  text: `Plain text body ${token}`,
  html: `<p>HTML body <b>${token}</b></p>`,
  messageId,
  inReplyTo: "<original@mail.example>",
  references: ["<original@mail.example>"],
  attachments: [{ filename: "notes.txt", contentType: "text/plain", contentBase64: btoa("attachment content") }],
};
const raw = buildMessage(mime);
const send = await api("/v1/send", { from, recipients: [user], raw });
check(
  send.status === 200 && send.json.ok === true && send.json.accepted?.includes(user),
  "/v1/send accepted by the SMTP server",
  JSON.stringify(send.json).slice(0, 120),
);

const spoof = await api("/v1/send", { from: "boss@elsewhere.example", recipients: [user], raw });
check(spoof.status === 403, "an address outside ALLOWED_FROM is refused", String(spoof.status));

const imap = await Imap.connect(imapHost);
await imap.cmd(`LOGIN "${user}" "${pass}"`);
const inbox = await findMessage(imap, "INBOX", token);
check(inbox !== null, "message arrived in the inbox");
if (inbox) {
  const unfold = inbox.replace(/\r?\n[ \t]+/g, " ");
  check(
    /^From: .*<demo@sendasbridge\.example>/im.test(unfold),
    "From header is the custom address",
    unfold.match(/^From: .*$/im)?.[0],
  );
  check(unfold.includes(`Message-ID: ${messageId}`), "Message-ID from the sender's own domain is preserved");
  check(/^In-Reply-To: <original@mail\.example>/im.test(unfold), "In-Reply-To (thread) header is preserved");
  check(
    /=\?UTF-8\?B\?/i.test(unfold) && /multipart\/mixed/i.test(unfold),
    "UTF-8 headers encoded and attachment present (multipart/mixed)",
  );
  check(!/^Bcc:/im.test(unfold), "no Bcc header on the delivered message");
}

const append = await api("/v1/append", { raw: buildMessage({ ...mime, bcc: ["hidden@example.com"] }) });
check(
  append.status === 200 && append.json.ok === true,
  "/v1/append filed a copy over IMAP",
  JSON.stringify(append.json).slice(0, 120),
);
const listing = await imap.cmd('LIST "" "*"');
const sentFolder =
  listing
    .split("\n")
    .find((line) => /\\Sent\b/i.test(line))
    ?.match(/"([^"]+)"\s*$/)?.[1] ?? "Sent";
console.log(`      (Sent folder reported by the server: ${sentFolder})`);
const copy = await findMessage(imap, sentFolder, token, 20_000);
check(copy !== null, "Sent copy is in the server's Sent folder");
if (copy) check(/^Bcc: hidden@example\.com/im.test(copy), "Sent copy keeps the Bcc line");
imap.close();

console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
