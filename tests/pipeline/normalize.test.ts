import { describe, expect, it } from "vitest";
import { canonicalize, computeContentHash } from "src/pipeline/normalize.js";
import { loadRawSnapshot } from "tests/helpers/snapshots.js";

describe("canonicalize", () => {
  it("遞迴排序 key，陣列順序不變", () => {
    expect(canonicalize({ b: 1, a: { d: [3, 1], c: null } }, [])).toBe('{"a":{"c":null,"d":[3,1]},"b":1}');
  });

  it("排除易變欄位，支援 * 代表任一陣列元素", () => {
    const value = { keep: 1, noise: 2, items: [{ id: "a", stamp: 1 }, { id: "b", stamp: 2 }] };
    expect(canonicalize(value, ["noise", "items.*.stamp"])).toBe('{"items":[{"id":"a"},{"id":"b"}],"keep":1}');
  });
});

describe("computeContentHash", () => {
  it("key 順序不同但內容相同時 hash 相同", () => {
    const raw = loadRawSnapshot();
    const reordered = Object.fromEntries(Object.entries(raw).reverse());
    expect(computeContentHash(reordered)).toBe(computeContentHash(raw));
    expect(computeContentHash(raw)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("實質欄位不同時 hash 不同", () => {
    const raw = loadRawSnapshot();
    const changed = loadRawSnapshot();
    (changed.variations as Array<Record<string, unknown>>)[0].quantity = 1;
    expect(computeContentHash(changed)).not.toBe(computeContentHash(raw));
  });

  it("只有易變欄位不同時 hash 相同", () => {
    const raw = loadRawSnapshot();
    const changed = { ...loadRawSnapshot(), wish_list_items: ["someone"] };
    expect(computeContentHash(changed, ["wish_list_items"])).toBe(computeContentHash(raw, ["wish_list_items"]));
  });
});
