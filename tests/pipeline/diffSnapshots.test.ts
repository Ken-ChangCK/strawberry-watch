import { describe, expect, it } from "vitest";
import type { ObservedSnapshot, ProductView } from "src/domain/types.js";
import { diffSnapshots, hashSummary } from "src/pipeline/diffSnapshots.js";
import { loadProductView } from "tests/helpers/snapshots.js";

const OBSERVED_AT = "2026-12-14T09:45:00.000Z";

function snapshot(hash: string, mutate?: (product: ProductView) => void): ObservedSnapshot {
  const product = loadProductView();
  mutate?.(product);
  return { hash, product };
}

describe("diffSnapshots", () => {
  it("首次觀測只產生 baseline，包含開賣時間、追蹤欄位與全部取貨日", () => {
    const events = diffSnapshots(null, snapshot("h1"), { observedAt: OBSERVED_AT });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "snapshotBaseline",
      schemaVersion: 1,
      observedAt: OBSERVED_AT,
      fromHash: null,
      toHash: "h1",
      title: "草莓大福8入",
      availableStartTime: "2026-12-07T10:00:00.000Z",
      availableEndTime: null,
      fields: { title: "草莓大福8入", maxOrderQuantity: 2, priceCents: 650, status: "active", schedulePublishAt: "2027-04-01T10:00:00.000Z" },
    });
    expect(events[0].type === "snapshotBaseline" && events[0].variants).toHaveLength(12);
  });

  it("內容相同時沒有事件", () => {
    expect(diffSnapshots(snapshot("h1"), snapshot("h1"), { observedAt: OBSERVED_AT })).toEqual([]);
  });

  it("產生全部事件類型，順序為開賣時間、結束時間、欄位、新增、數量、移除", () => {
    const previous = snapshot("h1");
    const current = snapshot("h2", (product) => {
      product.availableStartTime = "2026-12-14T10:00:00.000Z";
      product.availableEndTime = "2026-12-14T22:00:00.000Z";
      product.title = "【5盒組】草莓大福8入";
      product.maxOrderQuantity = 1;
      product.variants[0].quantity = 10;
      product.variants.splice(11, 1);
      product.variants.push({ key: "new-key", name: "12/21 / 5", quantity: 10, priceCents: 3250 });
    });
    const events = diffSnapshots(previous, current, { observedAt: OBSERVED_AT });
    expect(events.map((event) => event.type)).toEqual([
      "saleScheduleChanged",
      "saleEndChanged",
      "productFieldChanged",
      "productFieldChanged",
      "variantAdded",
      "variantQuantityChanged",
      "variantRemoved",
    ]);
    expect(events[0]).toMatchObject({ from: "2026-12-07T10:00:00.000Z", to: "2026-12-14T10:00:00.000Z" });
    expect(events[1]).toMatchObject({ from: null, to: "2026-12-14T22:00:00.000Z" });
    expect(events[2]).toMatchObject({ field: "title", from: "草莓大福8入", to: "【5盒組】草莓大福8入" });
    expect(events[3]).toMatchObject({ field: "maxOrderQuantity", from: 2, to: 1 });
    expect(events[4]).toMatchObject({ variant: { key: "new-key", quantity: 10 } });
    expect(events[5]).toMatchObject({ variant: { key: "6b12308c51e8f6000f7d2867", name: "12/9 / 5" }, from: 0, to: 10 });
    expect(events[6]).toMatchObject({ variant: { name: "12/20 / 5" }, lastQuantity: 0 });
    for (const event of events) {
      expect(event).toMatchObject({ fromHash: "h1", toHash: "h2", observedAt: OBSERVED_AT, schemaVersion: 1 });
    }
  });

  it("數量 10→7 也產生事件（保留完整銷售曲線）", () => {
    const previous = snapshot("h1", (product) => (product.variants[0].quantity = 10));
    const current = snapshot("h2", (product) => (product.variants[0].quantity = 7));
    expect(diffSnapshots(previous, current, { observedAt: OBSERVED_AT })).toMatchObject([
      { type: "variantQuantityChanged", from: 10, to: 7 },
    ]);
  });

  it("摘要改變時只記錄 hash，不存全文", () => {
    const previous = snapshot("h1");
    const current = snapshot("h2", (product) => (product.summary = "每單上限1組"));
    const [event] = diffSnapshots(previous, current, { observedAt: OBSERVED_AT });
    expect(event).toMatchObject({
      type: "productFieldChanged",
      field: "summaryHash",
      from: hashSummary(previous.product.summary),
      to: hashSummary("每單上限1組"),
    });
    expect(JSON.stringify(event)).not.toContain("每單上限");
  });

  it("同樣輸入得到相同 id；同一組 hash 在不同時間重複出現時 id 不同", () => {
    const previous = snapshot("h1");
    const current = snapshot("h2", (product) => (product.variants[0].quantity = 1));
    const first = diffSnapshots(previous, current, { observedAt: OBSERVED_AT });
    const again = diffSnapshots(previous, current, { observedAt: OBSERVED_AT });
    const later = diffSnapshots(previous, current, { observedAt: "2026-12-14T10:05:00.000Z" });
    expect(again[0].id).toBe(first[0].id);
    expect(later[0].id).not.toBe(first[0].id);
    expect(first[0].id).toMatch(/^[0-9a-f]{64}$/);
  });

  it("同一次比對中的不同事件 id 互不相同", () => {
    const previous = snapshot("h1");
    const current = snapshot("h2", (product) => {
      product.variants[0].quantity = 1;
      product.variants[1].quantity = 1;
    });
    const ids = diffSnapshots(previous, current, { observedAt: OBSERVED_AT }).map((event) => event.id);
    expect(new Set(ids).size).toBe(2);
  });
});
