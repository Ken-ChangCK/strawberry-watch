import { describe, expect, it } from "vitest";
import { getSaleWindow, isInSaleWindow } from "src/pipeline/saleWindow.js";

describe("saleWindow", () => {
  const start = "2026-12-09T10:00:00.000Z";

  it("開賣前後各 30 分鐘", () => {
    expect(getSaleWindow(start)).toEqual({
      start: new Date("2026-12-09T09:30:00.000Z"),
      end: new Date("2026-12-09T10:30:00.000Z"),
    });
  });

  it("邊界含起點與終點", () => {
    expect(isInSaleWindow(start, new Date("2026-12-09T09:29:59.000Z"))).toBe(false);
    expect(isInSaleWindow(start, new Date("2026-12-09T09:30:00.000Z"))).toBe(true);
    expect(isInSaleWindow(start, new Date("2026-12-09T10:30:00.000Z"))).toBe(true);
    expect(isInSaleWindow(start, new Date("2026-12-09T10:30:01.000Z"))).toBe(false);
  });
});
