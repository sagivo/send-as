import { afterEach, describe, expect, test } from "bun:test";
import { FakeImap, FakeSmtp } from "../test/fake-mail";
import { fromAddress, handle, secretsMatch } from "./index";
import { setConnector, type ConnectFn } from "./net";

const SECRET = "x".repeat(32);
const env = {
  RELAY_SECRET: SECRET,
  SMTP_HOST: "mail.biz.com",
  SMTP_PORT: "465",
  SMTP_SECURITY: "tls",
  SMTP_USER: "me@biz.com",
  SMTP_PASS: "secret",
  ALLOWED_FROM: "me@biz.com, sales@biz.com",
  GMAIL_ADDRESS: "",
  GMAIL_APP_PASSWORD: "",
} as unknown as Env;

const raw = (from = "me@biz.com") => `From: Me <${from}>\r\nTo: a@x.com\r\nSubject: hi\r\n\r\nbody\r\n`;

function call(
  path: string,
  init: { method?: string; auth?: string | null; body?: unknown; env?: Partial<Env>; headers?: HeadersInit } = {},
) {
  const headers = new Headers(init.headers);
  if (init.auth !== null) headers.set("authorization", `Bearer ${init.auth ?? SECRET}`);
  return handle(
    new Request(`https://relay.example.workers.dev${path}`, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
    { ...env, ...init.env } as Env,
  );
}

afterEach(() => setConnector());

describe("auth", () => {
  test("the health check is public and tells nothing", async () => {
    const response = await call("/", { auth: null });
    expect(await response.json()).toEqual({ name: "sendas-bridge-relay", version: "0.1.0", ok: true });
  });
  test("every /v1 call needs the secret", async () => {
    for (const auth of [null, "wrong", ""]) expect((await call("/v1/info", { auth })).status).toBe(401);
  });
  test("a missing or short RELAY_SECRET refuses to run", async () => {
    expect((await call("/v1/info", { env: { RELAY_SECRET: "short" } })).status).toBe(500);
  });
  test("constant-time compare", async () => {
    expect(await secretsMatch("a", "a")).toBe(true);
    expect(await secretsMatch("a", "b")).toBe(false);
    expect(await secretsMatch("", SECRET)).toBe(false);
  });
  test("only browser extensions get CORS headers, never web pages", async () => {
    const ext = await call("/v1/info", { headers: { origin: "chrome-extension://abc" } });
    expect(ext.headers.get("access-control-allow-origin")).toBe("chrome-extension://abc");
    const web = await call("/v1/info", { headers: { origin: "https://evil.example" } });
    expect(web.headers.get("access-control-allow-origin")).toBeNull();
    const preflight = await handle(
      new Request("https://r.dev/v1/send", { method: "OPTIONS", headers: { origin: "https://evil.example" } }),
      env,
    );
    expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("/v1/info", () => {
  test("lists allowed senders and never returns secrets", async () => {
    const body = await (await call("/v1/info")).json<any>();
    expect(body).toMatchObject({
      ok: true,
      from: ["me@biz.com", "sales@biz.com"],
      smtpHost: "mail.biz.com",
      imap: false,
    });
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});

describe("/v1/send", () => {
  function useSmtp(server = new FakeSmtp()) {
    setConnector(server.connect as ConnectFn);
    return server;
  }
  test("relays the message through SMTP", async () => {
    const server = useSmtp();
    const response = await call("/v1/send", {
      body: { from: "me@biz.com", recipients: ["a@x.com", "me@gmail.com"], raw: raw() },
    });
    expect(await response.json()).toMatchObject({ ok: true, accepted: ["a@x.com", "me@gmail.com"] });
    expect(server.messages[0]).toMatchObject({ from: "me@biz.com", rcpts: ["a@x.com", "me@gmail.com"] });
  });
  test("refuses From addresses that aren't allowed", async () => {
    const server = useSmtp();
    const response = await call("/v1/send", {
      body: { from: "boss@other.com", recipients: ["a@x.com"], raw: raw("boss@other.com") },
    });
    expect(response.status).toBe(403);
    expect(server.connections).toBe(0);
  });
  test("the From header must match the envelope sender", async () => {
    const server = useSmtp();
    const response = await call("/v1/send", {
      body: { from: "me@biz.com", recipients: ["a@x.com"], raw: raw("sales@biz.com") },
    });
    expect(response.status).toBe(400);
    expect(server.connections).toBe(0);
  });
  test("validates recipients", async () => {
    useSmtp();
    for (const recipients of [[], ["not-an-email"], ["a@x.com\r\nRCPT TO:<evil@x.com>"], Array(101).fill("a@x.com")]) {
      expect((await call("/v1/send", { body: { from: "me@biz.com", recipients, raw: raw() } })).status).toBe(400);
    }
  });
  test("SMTP failures are reported with their stage, without leaking the password", async () => {
    useSmtp(new FakeSmtp({ pass: "different" }));
    const response = await call("/v1/send", { body: { from: "me@biz.com", recipients: ["a@x.com"], raw: raw() } });
    const body = await response.json<any>();
    expect(response.status).toBe(502);
    expect(body).toMatchObject({ ok: false, stage: "auth", retryable: false });
    expect(JSON.stringify(body)).not.toContain("secret");
  });
  test("port 25 (and any other unlisted port) is refused before connecting", async () => {
    const server = useSmtp();
    for (const SMTP_PORT of ["25", "22", "8080"]) {
      const response = await call("/v1/send", {
        env: { SMTP_PORT },
        body: { from: "me@biz.com", recipients: ["a@x.com"], raw: raw() },
      });
      expect(response.status).toBe(502);
      expect((await response.json<any>()).message).toContain("Port 25");
    }
    expect(server.connections).toBe(0);
  });
  test("ALLOWED_FROM defaults to the SMTP user", async () => {
    useSmtp();
    const response = await call("/v1/send", {
      env: { ALLOWED_FROM: "" },
      body: { from: "me@biz.com", recipients: ["a@x.com"], raw: raw() },
    });
    expect(response.status).toBe(200);
  });
});

describe("/v1/verify and /v1/append", () => {
  test("verify checks SMTP login without sending", async () => {
    const server = new FakeSmtp();
    setConnector(server.connect as ConnectFn);
    expect(await (await call("/v1/verify", { method: "POST" })).json()).toEqual({ ok: true, smtp: { ok: true } });
    expect(server.messages).toHaveLength(0);
  });
  test("verify reports a bad login as data, not an error", async () => {
    setConnector(new FakeSmtp({ pass: "other" }).connect as ConnectFn);
    expect(await (await call("/v1/verify", { method: "POST" })).json()).toMatchObject({
      ok: false,
      smtp: { ok: false, stage: "auth" },
    });
  });
  test("append needs the Gmail app password to be configured", async () => {
    expect((await call("/v1/append", { body: { raw: raw() } })).status).toBe(400);
  });
  test("append files the message into Gmail's Sent folder", async () => {
    const imap = new FakeImap();
    setConnector(imap.connect as ConnectFn);
    const response = await call("/v1/append", {
      env: { GMAIL_ADDRESS: "me@gmail.com", GMAIL_APP_PASSWORD: "abcd abcd abcd abcd" },
      body: { raw: raw() },
    });
    expect(await response.json()).toEqual({ ok: true });
    expect(imap.appended[0]).toMatchObject({ mailbox: "[Gmail]/Sent Mail", flags: "\\Seen", data: raw() });
  });
  test("append refuses messages from addresses the relay doesn't own", async () => {
    setConnector(new FakeImap().connect as ConnectFn);
    const response = await call("/v1/append", {
      env: { GMAIL_ADDRESS: "me@gmail.com", GMAIL_APP_PASSWORD: "x" },
      body: { raw: raw("boss@other.com") },
    });
    expect(response.status).toBe(403);
  });
});

describe("fromAddress", () => {
  test("parses plain, named, folded and quoted forms", () => {
    expect(fromAddress("From: a@b.com\r\n\r\nx")).toBe("a@b.com");
    expect(fromAddress('From: "Doe, J" <A@B.com>\r\nTo: x\r\n\r\nx')).toBe("a@b.com");
    expect(fromAddress("To: x\r\nFrom: =?UTF-8?B?4pyT?=\r\n <a@b.com>\r\n\r\nFrom: fake@x.com")).toBe("a@b.com");
    expect(fromAddress("Subject: x\r\n\r\nFrom: body@x.com")).toBeNull();
  });
});
