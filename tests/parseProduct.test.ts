import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseProduct, sliceJsonObject } from "../src/parseProduct.js";

const fixtureHtml = readFileSync(path.join(import.meta.dirname, "fixtures", "product-page.html"), "utf8");

describe("sliceJsonObject", () => {
  it("略過字串中的大括號與跳脫引號", () => {
    const text = 'x = {"a":"}{\\"","b":{"c":1}}; rest';
    expect(JSON.parse(sliceJsonObject(text, 4))).toEqual({ a: '}{"', b: { c: 1 } });
  });

  it("物件未結束時拋錯", () => {
    expect(() => sliceJsonObject('{"a":1', 0)).toThrow("Unterminated");
  });
});

describe("parseProduct", () => {
  it("從真實頁面結構取出開賣時間與各取貨日庫存", () => {
    const snapshot = parseProduct(fixtureHtml);
    expect(snapshot.title).toBe("草莓大福8入");
    expect(snapshot.availableStartTime).toBe("2026-12-07T10:00:00.000Z");
    expect(snapshot.variants).toEqual([
      { key: "6b12308c51e8f6000f7d2867", name: "12/9 / 5", quantity: 0 },
      { key: "6b12308c51e8f6000f7d2869", name: "12/10 / 5", quantity: 0 },
      { key: "6b12308c51e8f6000f7d286b", name: "12/11 / 5", quantity: 0 },
    ]);
  });

  it("site busy 頁（沒有商品資料）拋錯", () => {
    expect(() => parseProduct("<title>The site is now busy.</title>")).toThrow("找不到商品資料");
  });

  it("規格缺少 quantity 拋錯", () => {
    const html = `app.value('product', {"variations":[{"key":"k1"}]});`;
    expect(() => parseProduct(html)).toThrow("缺少 quantity");
  });
});
