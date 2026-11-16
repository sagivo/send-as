import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { onRequest } from "../../functions/ingest/[[path]]";

afterEach(() => {
  // Restore fetch even when a request assertion fails.
  fetchSpy?.mockRestore();
});

let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

async function proxy(path: string, headers: HeadersInit = {}) {
  const request = new Request(`https://example.com/ingest${path}`, { headers });
  return onRequest({ request } as Parameters<typeof onRequest>[0]);
}

describe("analytics reverse proxy", () => {
  test("routes events and assets to their configured hosts", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    await proxy("/e/?v=1");
    expect(String(fetchSpy.mock.calls[0]![0])).toBe("https://us.i.posthog.com/e/?v=1");
    await proxy("/static/array.js");
    expect(String(fetchSpy.mock.calls[1]![0])).toBe("https://us-assets.i.posthog.com/static/array.js");
  });

  for (const path of ["//attacker.invalid/events", "/\\attacker.invalid/events", "///attacker.invalid/events"]) {
    test(`keeps ${JSON.stringify(path)} on the configured upstream`, async () => {
      fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
      await proxy(path);
      const target = new URL(String(fetchSpy.mock.calls[0]![0]));
      expect(target.origin).toBe("https://us.i.posthog.com");
    });
  }

  test("does not forward app credentials upstream", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    await proxy("/e/", { cookie: "session=private", authorization: "Bearer private" });
    const headers = new Headers(fetchSpy.mock.calls[0]![1]!.headers);
    expect(headers.has("cookie")).toBe(false);
    expect(headers.has("authorization")).toBe(false);
  });
});
