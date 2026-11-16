import { describe, expect, test } from "bun:test";
import { formatPrice, getPlan, PAID_PLANS, PLANS } from "./plans";

describe("plans", () => {
  test("ids are unique and a free plan exists", () => {
    expect(new Set(PLANS.map((p) => p.id)).size).toBe(PLANS.length);
    expect(PLANS.some((p) => p.price === 0)).toBe(true);
  });

  test("paid plans exclude free", () => {
    expect(PAID_PLANS.every((p) => p.price > 0)).toBe(true);
  });

  test("getPlan falls back to the free plan", () => {
    expect(getPlan("pro").id).toBe("pro");
    expect(getPlan("unknown").id).toBe("free");
    expect(getPlan(null).id).toBe("free");
  });

  test("formatPrice renders whole amounts without decimals", () => {
    expect(formatPrice(getPlan("pro"))).toBe("$19");
  });
});
