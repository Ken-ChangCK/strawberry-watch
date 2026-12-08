import { describe, expect, it } from "vitest";
import type { ObservedSnapshot, ProductView } from "src/domain/types.js";
import { diffSnapshots } from "src/pipeline/diffSnapshots.js";
import { EMPTY_STATE, projectState } from "src/pipeline/projectState.js";
import { loadProductView } from "tests/helpers/snapshots.js";

function snapshot(hash: string, mutate?: (product: ProductView) => void): ObservedSnapshot {
  const product = loadProductView();
  mutate?.(product);
  return { hash, product };
}

describe("projectState", () => {
  it("沒有事件時為空狀態", () => {
    expect(projectState([])).toEqual(EMPTY_STATE);
  });

  it("依序套用事件後，狀態等於最後一個快照的內容", () => {
    const first = snapshot("h1");
    const second = snapshot("h2", (product) => {
      product.availableStartTime = "2026-12-14T10:00:00.000Z";
      product.availableEndTime = "2026-12-14T22:00:00.000Z";
      product.title = "【5盒組】草莓大福8入";
      product.status = "draft";
      product.variants[0].quantity = 10;
      product.variants.splice(11, 1);
      product.variants.push({ key: "new-key", name: "12/21 / 5", quantity: 4, priceCents: 3250 });
    });
    const third = snapshot("h3", (product) => {
      Object.assign(product, second.product, { variants: second.product.variants.map((variant) => ({ ...variant })) });
      product.variants[0].quantity = 3;
    });
    const events = [
      ...diffSnapshots(null, first, { observedAt: "2026-12-08T01:00:00.000Z" }),
      ...diffSnapshots(first, second, { observedAt: "2026-12-08T01:15:00.000Z" }),
      ...diffSnapshots(second, third, { observedAt: "2026-12-08T01:30:00.000Z" }),
    ];

    const state = projectState(events);
    expect(state.lastHash).toBe("h3");
    expect(state.lastObservedAt).toBe("2026-12-08T01:30:00.000Z");
    expect(state.availableStartTime).toBe("2026-12-14T10:00:00.000Z");
    expect(state.availableEndTime).toBe("2026-12-14T22:00:00.000Z");
    expect(state.fields?.status).toBe("draft");
    expect(state.fields?.title).toBe("【5盒組】草莓大福8入");
    expect(Object.keys(state.variants)).toHaveLength(12);
    expect(state.variants["6b12308c51e8f6000f7d2867"]).toEqual({ name: "12/9 / 5", quantity: 3 });
    expect(state.variants["new-key"]).toEqual({ name: "12/21 / 5", quantity: 4 });
  });

  it("不修改傳入的事件", () => {
    const events = diffSnapshots(null, snapshot("h1"), { observedAt: "2026-12-08T01:00:00.000Z" });
    const before = JSON.stringify(events);
    projectState(events);
    expect(JSON.stringify(events)).toBe(before);
  });
});
