import { describe, expect, it } from "vitest";
import { diffSnapshot } from "../src/diffSnapshot.js";
import { formatEvent, formatTaipeiTime, shouldNotify } from "../src/formatMessage.js";
import { toHistoryRow } from "../src/store.js";
import type { ProductSnapshot } from "../src/types.js";

const base: ProductSnapshot = {
  title: "草莓大福8入",
  availableStartTime: "2026-12-07T10:00:00.000Z",
  variants: [
    { key: "a", name: "12/9 / 5", quantity: 0 },
    { key: "b", name: "12/10 / 5", quantity: 3 },
    { key: "c", name: "12/11 / 5", quantity: 0 },
  ],
};

describe("diffSnapshot", () => {
  it("首次執行只產生 baseline", () => {
    expect(diffSnapshot(null, base)).toEqual([{ type: "baseline", snapshot: base }]);
  });

  it("狀態相同時沒有事件", () => {
    expect(diffSnapshot(base, structuredClone(base))).toEqual([]);
  });

  it("偵測開賣時間、補貨、售完、新增與下架取貨日", () => {
    const current: ProductSnapshot = {
      ...base,
      availableStartTime: "2026-12-14T10:00:00.000Z",
      variants: [
        { key: "a", name: "12/9 / 5", quantity: 2 },
        { key: "b", name: "12/10 / 5", quantity: 0 },
        { key: "d", name: "12/21 / 5", quantity: 10 },
      ],
    };
    expect(diffSnapshot(base, current)).toEqual([
      { type: "saleScheduleChanged", from: "2026-12-07T10:00:00.000Z", to: "2026-12-14T10:00:00.000Z" },
      { type: "restocked", variant: current.variants[0], from: 0 },
      { type: "soldOut", variant: current.variants[1] },
      { type: "newVariant", variant: current.variants[2] },
      { type: "variantRemoved", variant: base.variants[2] },
    ]);
  });

  it("數量增減但仍有貨不產生事件", () => {
    const current = { ...base, variants: base.variants.map((variant) => (variant.key === "b" ? { ...variant, quantity: 1 } : variant)) };
    expect(diffSnapshot(base, current)).toEqual([]);
  });
});

describe("formatMessage", () => {
  it("以台灣時間顯示", () => {
    expect(formatTaipeiTime("2026-12-07T10:00:00.000Z")).toBe("12/7（一）18:00");
    expect(formatTaipeiTime(null)).toBe("未設定");
  });

  it("補貨訊息包含取貨日與數量，售完不推播", () => {
    const variant = { key: "a", name: "12/9 / 5", quantity: 2 };
    expect(formatEvent({ type: "restocked", variant, from: 0 })).toBe("🍓 有貨！12/9 / 5 剩 2");
    expect(shouldNotify({ type: "soldOut", variant })).toBe(false);
    expect(shouldNotify({ type: "restocked", variant, from: 0 })).toBe(true);
  });
});

describe("toHistoryRow", () => {
  it("輸出 CSV 列並跳脫逗號", () => {
    const variant = { key: "a", name: "12/9, 5", quantity: 2 };
    expect(toHistoryRow("2026-12-07T12:00:00.000Z", { type: "restocked", variant, from: 0 })).toBe(
      '2026-12-07T12:00:00.000Z,restocked,"12/9, 5",2,from=0\n',
    );
  });
});
