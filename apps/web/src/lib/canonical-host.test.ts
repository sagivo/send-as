import { describe, expect, test } from "bun:test";
import { onRequest } from "../../functions/_middleware";

async function run(url: string) {
  let passedThrough = false;
  const response = await onRequest({
    request: new Request(url),
    next: async () => {
      passedThrough = true;
      return new Response("page");
    },
  } as unknown as Parameters<typeof onRequest>[0]);
  return { response, passedThrough };
}

describe("www → apex redirect", () => {
  test("301s www to the apex, keeping path and query", async () => {
    const { response, passedThrough } = await run("https://www.getsendas.com/docs/setup?a=1#x");
    expect(passedThrough).toBe(false);
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://getsendas.com/docs/setup?a=1");
  });

  test("redirects the www root too", async () => {
    const { response } = await run("https://www.getsendas.com/");
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://getsendas.com/");
  });

  test("passes the apex, pages.dev and other hosts through", async () => {
    for (const url of ["https://getsendas.com/", "https://send-as.pages.dev/x", "http://localhost:8788/"]) {
      const { passedThrough } = await run(url);
      expect(passedThrough).toBe(true);
    }
  });
});
