import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ObservationError } from "src/domain/errors.js";
import { parseRawProduct } from "src/source/parseRawProduct.js";

const SNAPSHOT_FILE = path.join(import.meta.dirname, "..", "fixtures", "snapshots", "strawberry-dafu-2026-12-08.json");

/** 每個測試都拿一份新的真實快照，可自由修改 */
function loadSnapshot(): Record<string, unknown> {
  return JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")) as Record<string, unknown>;
}

function captureError(run: () => unknown): ObservationError {
  try {
    run();
  } catch (error) {
    if (error instanceof ObservationError) return error;
    throw error;
  }
  throw new Error("預期拋出 ObservationError");
}

describe("parseRawProduct", () => {
  it("把真實快照轉成 ProductView", () => {
    const product = parseRawProduct(loadSnapshot());
    expect(product).toMatchObject({
      title: "草莓大福8入",
      availableStartTime: "2026-12-07T10:00:00.000Z",
      availableEndTime: null,
      schedulePublishAt: "2027-04-01T10:00:00.000Z",
      status: "active",
      maxOrderQuantity: 2,
      priceCents: 650,
    });
    expect(product.summary).toContain("每單上限2組");
    expect(product.variants).toHaveLength(12);
    expect(product.variants[0]).toEqual({
      key: "6b12308c51e8f6000f7d2867",
      name: "12/9 / 5",
      quantity: 0,
      priceCents: 3250,
    });
  });

  it("可選欄位為 null 或缺少時轉為 null", () => {
    const raw = loadSnapshot();
    raw.available_start_time = null;
    raw.available_end_time = "2026-12-08T22:00:00.000Z";
    delete raw.schedule_publish_at;
    delete raw.summary_translations;
    const product = parseRawProduct(raw);
    expect(product.availableStartTime).toBeNull();
    expect(product.availableEndTime).toBe("2026-12-08T22:00:00.000Z");
    expect(product.schedulePublishAt).toBeNull();
    expect(product.summary).toBeNull();
  });

  it("缺少 variations 時為 schemaMismatch，並保留原始 JSON", () => {
    const raw = loadSnapshot();
    delete raw.variations;
    const error = captureError(() => parseRawProduct(raw));
    expect(error.kind).toBe("schemaMismatch");
    expect(error.message).toContain("variations");
    expect(error.raw).toBe(raw);
  });

  it("quantity 型別錯誤時為 schemaMismatch，訊息指出欄位路徑", () => {
    const raw = loadSnapshot();
    (raw.variations as Array<Record<string, unknown>>)[3].quantity = "5";
    const error = captureError(() => parseRawProduct(raw));
    expect(error.kind).toBe("schemaMismatch");
    expect(error.message).toContain("variations.3.quantity");
  });

  it("available_start_time 不是 ISO 日期時為 schemaMismatch", () => {
    const raw = loadSnapshot();
    raw.available_start_time = "明天晚上";
    expect(captureError(() => parseRawProduct(raw)).kind).toBe("schemaMismatch");
  });

  it("輸入不是物件時為 schemaMismatch", () => {
    expect(captureError(() => parseRawProduct("not an object")).kind).toBe("schemaMismatch");
  });
});
