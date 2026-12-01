import { describe, expect, test } from "bun:test";
import { FakeImap, FakeSmtp } from "../test/fake-mail";
import { imapAppendSent, imapCheck, parseSentMailbox } from "./imap";
import { MailError } from "./net";
import { smtpSession, type SmtpConfig } from "./smtp";

const config: SmtpConfig = {
  host: "mail.biz.com",
  port: 465,
  security: "tls",
  username: "me@biz.com",
  password: "secret",
  clientName: "biz.com",
};

describe("SMTP client", () => {
  test("logs in over implicit TLS without sending when there is no envelope", async () => {
    const server = new FakeSmtp();
    await smtpSession(config, undefined, server.connect);
    expect(server.transcript).toEqual(["EHLO biz.com", "<auth redacted>", "QUIT"]);
    expect(server.messages).toHaveLength(0);
  });

  test("relays a message, dot-stuffing lines that start with a dot", async () => {
    const server = new FakeSmtp();
    const raw = "Subject: hi\r\n\r\n.hidden dot\r\nbye\r\n";
    const result = await smtpSession(
      config,
      { from: "me@biz.com", recipients: ["a@x.com", "b@x.com"], raw },
      server.connect,
    );
    expect(result.accepted).toEqual(["a@x.com", "b@x.com"]);
    expect(server.messages[0]).toMatchObject({ from: "me@biz.com", rcpts: ["a@x.com", "b@x.com"] });
    expect(server.messages[0]!.data).toBe(raw);
  });

  test("STARTTLS upgrades before authenticating (AUTH is only offered afterwards)", async () => {
    const server = new FakeSmtp({ starttls: true });
    await smtpSession({ ...config, port: 587, security: "starttls" }, undefined, server.connect);
    expect(server.transcript.filter((line) => line.startsWith("EHLO"))).toHaveLength(2);
    expect(server.transcript).toContain("STARTTLS");
    expect(server.tls).toBe(true);
  });

  test("STARTTLS mode errors clearly if the server doesn't offer it", async () => {
    const server = new FakeSmtp();
    await expect(smtpSession({ ...config, security: "starttls" }, undefined, server.connect)).rejects.toMatchObject({
      stage: "tls",
    });
  });

  test("a wrong password is a permanent auth error", async () => {
    const error = await smtpSession({ ...config, password: "nope" }, undefined, new FakeSmtp().connect).catch((e) => e);
    expect(error).toBeInstanceOf(MailError);
    expect(error).toMatchObject({ stage: "auth", permanent: true, code: 535 });
    expect(error.message).toContain("username or password");
  });

  test("falls back to AUTH LOGIN", async () => {
    const server = new FakeSmtp({ authLine: "AUTH LOGIN" });
    await smtpSession(config, undefined, server.connect);
    // AUTH LOGIN is a three-step exchange (all redacted in the transcript).
    expect(server.transcript.filter((line) => line === "<auth redacted>")).toHaveLength(3);
  });

  test("a rejected recipient is reported but the rest is delivered; all rejected is an error", async () => {
    const partial = new FakeSmtp({ rejectRcpt: (e) => e === "bad@x.com" });
    const result = await smtpSession(
      config,
      { from: "me@biz.com", recipients: ["a@x.com", "bad@x.com"], raw: "S: x\r\n\r\nhi\r\n" },
      partial.connect,
    );
    expect(result.rejected).toEqual([{ email: "bad@x.com", reason: expect.stringContaining("550") }]);
    expect(partial.messages[0]!.rcpts).toEqual(["a@x.com"]);

    const none = new FakeSmtp({ rejectRcpt: () => true });
    await expect(
      smtpSession(config, { from: "me@biz.com", recipients: ["a@x.com"], raw: "x" }, none.connect),
    ).rejects.toMatchObject({ stage: "send" });
  });

  test("a non-SMTP greeting is rejected", async () => {
    const server = new FakeSmtp({ greeting: "SSH-2.0-OpenSSH\r\n" });
    await expect(smtpSession(config, undefined, server.connect)).rejects.toMatchObject({ stage: "connect" });
  });

  test("a silent server times out", async () => {
    const hang = async () => ({
      readable: new ReadableStream<Uint8Array>({}),
      writable: new WritableStream<Uint8Array>(),
      close: () => {},
    });
    await expect(smtpSession({ ...config, timeoutMs: 30 }, undefined, hang)).rejects.toMatchObject({
      stage: "connect",
      permanent: false,
    });
  });
});

describe("IMAP APPEND", () => {
  const imap = { host: "imap.gmail.com", port: 993, username: "me@gmail.com", password: "abcd abcd abcd abcd" };

  test("finds the Sent mailbox by SPECIAL-USE, even when localized", () => {
    expect(parseSentMailbox(['* LIST (\\HasNoChildren \\Sent) "/" "[Gmail]/Gesendet"'])).toBe("[Gmail]/Gesendet");
    expect(parseSentMailbox(['* LIST () "/" "INBOX"'])).toBe("[Gmail]/Sent Mail");
  });

  test("appends the raw message as read, with the exact byte length", async () => {
    const server = new FakeImap({ sentName: "[Gmail]/Enviados" });
    const raw = "From: me@biz.com\r\nSubject: héllo\r\n\r\nbody ✓\r\n";
    await imapAppendSent(imap, raw, server.connect);
    expect(server.appended).toEqual([{ mailbox: "[Gmail]/Enviados", flags: "\\Seen", data: raw }]);
  });

  test("bad app password is a clear auth error", async () => {
    const error = await imapCheck({ ...imap, password: "wrong" }, new FakeImap().connect).catch((e) => e);
    expect(error).toMatchObject({ stage: "auth" });
    expect(error.message).toContain("app password");
  });

  test("credentials can't inject IMAP commands", async () => {
    await expect(
      imapCheck({ ...imap, password: 'x"\r\na2 DELETE INBOX' }, new FakeImap().connect),
    ).rejects.toBeInstanceOf(MailError);
  });
});
