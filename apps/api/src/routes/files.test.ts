import { describe, expect, mock, test } from "bun:test";
import { Hono } from "hono";
import type { AppEnv } from "../types";
import { fileRoutes } from "./files";

const uploaded = new Date("2026-11-01T12:30:00.789Z");
const metadata = {
  etag: "current",
  httpEtag: '"current"',
  uploaded,
  writeHttpMetadata: (headers: Headers) => headers.set("content-type", "image/png"),
};

function request(headers: HeadersInit = {}, conditional = true) {
  const storage = {
    get: mock(async (_key: string, options?: unknown) =>
      conditional && options ? metadata : { ...metadata, body: new Uint8Array([1]) },
    ),
  };
  const app = new Hono<AppEnv>().basePath("/api").route("/", fileRoutes);
  return app.request("http://localhost/api/files/avatars/user/image.png", { headers }, {
    STORAGE: storage,
  } as unknown as CloudflareBindings);
}

describe("public file responses", () => {
  test("a failed If-Match takes precedence over cache revalidation", async () => {
    const response = await request({ "if-match": '"old"', "if-none-match": '"current"' });
    expect(response.status).toBe(412);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  test("a failed If-Unmodified-Since takes precedence over If-Modified-Since", async () => {
    const response = await request({
      "if-unmodified-since": "Tue, 01 Jan 2019 00:00:00 GMT",
      "if-modified-since": "Thu, 01 Jan 2099 00:00:00 GMT",
    });
    expect(response.status).toBe(412);
  });
  test("a successful If-Match still permits a 304", async () => {
    expect((await request({ "if-match": '"current"', "if-none-match": '"current"' })).status).toBe(304);
  });
  test("weak If-Match never satisfies a strong precondition", async () => {
    expect((await request({ "if-match": 'W/"current"', "if-none-match": '"current"' })).status).toBe(412);
  });
  test("supplies Last-Modified for clients using date revalidation", async () => {
    const response = await request({}, false);
    expect(response.status).toBe(200);
    expect(response.headers.get("last-modified")).toBe(uploaded.toUTCString());
  });
  test("serves the body when an upload is within the If-Unmodified-Since second", async () => {
    const response = await request({ "if-unmodified-since": uploaded.toUTCString() });
    expect(response.status).toBe(200);
    expect((await response.arrayBuffer()).byteLength).toBe(1);
  });
});
