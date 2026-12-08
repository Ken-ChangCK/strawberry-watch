import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isObservationError } from "src/domain/errors.js";
import { extractProductJson, sliceJsonObject } from "src/source/extractProductJson.js";

const pageHtml = readFileSync(path.join(import.meta.dirname, "..", "fixtures", "product-page.html"), "utf8");

describe("sliceJsonObject", () => {
  it("略過字串中的大括號與跳脫引號", () => {
    const text = 'x = {"a":"}{\\"","b":{"c":1}}; rest';
    expect(JSON.parse(sliceJsonObject(text, 4))).toEqual({ a: '}{"', b: { c: 1 } });
  });

  it("起點不是 { 或物件未結束時拋錯", () => {
    expect(() => sliceJsonObject("abc", 0)).toThrow("must start");
    expect(() => sliceJsonObject('{"a":1', 0)).toThrow("Unterminated");
  });
});

describe("extractProductJson", () => {
  it("從商品頁 HTML 截出未經修改的商品 JSON", () => {
    const raw = extractProductJson(pageHtml) as { title_translations: Record<string, string> };
    expect(raw.title_translations["zh-hant"]).toBe("草莓大福8入");
  });

  it("site busy 頁歸類為 blocked", () => {
    const busyHtml = "<html><title>The site is now busy. Please try refreshing the page.</title></html>";
    expect(() => extractProductJson(busyHtml)).toThrow(expect.objectContaining({ kind: "blocked" }));
  });

  it("商品資料不是合法 JSON 時歸類為 blocked", () => {
    let caught: unknown;
    try {
      extractProductJson("app.value('product', {\"a\": undefined});");
    } catch (error) {
      caught = error;
    }
    expect(isObservationError(caught, "blocked")).toBe(true);
  });
});
