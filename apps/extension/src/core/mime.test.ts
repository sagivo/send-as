import { describe, expect, test } from "bun:test";
import { buildMessage, encodeWords, formatAddress, isEmail, newMessageId } from "./mime";

const base = {
  from: { email: "me@biz.com", name: "Sam Ó'Brien" },
  to: ["a@example.com"],
  subject: "Héllo wörld",
  text: "plain",
  html: "<p>html</p>",
  messageId: "<id@biz.com>",
  date: new Date("2027-01-05T10:00:00Z"),
};

const decode = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));

describe("buildMessage", () => {
  test("has the expected headers and CRLF line endings", () => {
    const raw = buildMessage({ ...base, cc: ["c@example.com"], inReplyTo: "<x@y>", references: ["<x@y>"] });
    expect(raw).toContain("From: =?UTF-8?B?");
    expect(raw).toContain("<me@biz.com>");
    expect(raw).toContain("To: a@example.com\r\nCc: c@example.com\r\n");
    expect(raw).toContain("Date: Tue, 05 Jan 2027 10:00:00 +0000");
    expect(raw).toContain("Message-ID: <id@biz.com>\r\nIn-Reply-To: <x@y>\r\nReferences: <x@y>\r\nMIME-Version: 1.0");
    expect(raw).toContain("multipart/alternative");
    expect(raw.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });
  test("bodies are base64 UTF-8 parts", () => {
    const raw = buildMessage({ ...base, text: "héllo ✓" });
    const textPart = raw.split("text/plain")[1]!.split("\r\n\r\n")[1]!.split("\r\n--")[0]!;
    expect(decode(textPart)).toBe("héllo ✓");
  });
  test("Bcc only appears when asked for (Sent copy), never by default", () => {
    expect(buildMessage({ ...base })).not.toContain("Bcc:");
    expect(buildMessage({ ...base, bcc: ["hidden@example.com"] })).toContain("Bcc: hidden@example.com");
  });
  test("bcc-only mail uses undisclosed-recipients", () => {
    expect(buildMessage({ ...base, to: [] })).toContain("To: undisclosed-recipients:;");
  });
  test("attachments make it multipart/mixed", () => {
    const raw = buildMessage({
      ...base,
      attachments: [{ filename: 're"port.pdf', contentType: "application/pdf", contentBase64: "AAAA" }],
    });
    expect(raw).toContain("multipart/mixed");
    expect(raw).toContain('Content-Disposition: attachment; filename="re_port.pdf"');
  });
  test("header injection is rejected", () => {
    expect(() => buildMessage({ ...base, to: ["a@example.com\r\nBcc: evil@x.com"] })).toThrow();
    expect(() => buildMessage({ ...base, subject: "hi\r\nBcc: x" })).toThrow();
    expect(() => buildMessage({ ...base, from: { email: "me@biz.com", name: "x\nBcc: y" } })).toThrow();
  });
});

describe("helpers", () => {
  test("encodeWords leaves ASCII alone and splits long UTF-8", () => {
    expect(encodeWords("Plain subject")).toBe("Plain subject");
    const encoded = encodeWords("日本語".repeat(10));
    expect(encoded.split(" ").every((word) => word.startsWith("=?UTF-8?B?") && word.length <= 75)).toBe(true);
  });
  test("formatAddress quotes names with specials", () => {
    expect(formatAddress({ email: "a@b.co", name: "Acme, Inc." })).toBe('"Acme, Inc." <a@b.co>');
    expect(formatAddress({ email: "a@b.co" })).toBe("a@b.co");
  });
  test("isEmail accepts normal addresses and rejects junk", () => {
    for (const ok of ["a@b.co", "first.last+tag@sub.example.com"]) expect(isEmail(ok)).toBe(true);
    for (const bad of ["a@b", "a b@c.com", "<a@b.com>", "a@b.com, c@d.com", "ü@b.com", "a@b.com\r\n", ""])
      expect(isEmail(bad)).toBe(false);
  });
  test("Message-IDs use the sender's domain", () => {
    expect(newMessageId("biz.com")).toMatch(/^<[0-9a-f-]{36}@biz\.com>$/);
  });
});
