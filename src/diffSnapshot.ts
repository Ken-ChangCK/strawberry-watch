import type { ProductSnapshot, WatchEvent } from "src/types.js";

/** 比對前後兩次商品狀態，產生需要通知與紀錄的事件 */
export function diffSnapshot(previous: ProductSnapshot | null, current: ProductSnapshot): WatchEvent[] {
  if (!previous) {
    return [{ type: "baseline", snapshot: current }];
  }

  const events: WatchEvent[] = [];
  if (previous.availableStartTime !== current.availableStartTime) {
    events.push({ type: "saleScheduleChanged", from: previous.availableStartTime, to: current.availableStartTime });
  }

  const previousByKey = new Map(previous.variants.map((variant) => [variant.key, variant]));
  const currentKeys = new Set(current.variants.map((variant) => variant.key));

  for (const variant of current.variants) {
    const before = previousByKey.get(variant.key);
    if (!before) {
      events.push({ type: "newVariant", variant });
    } else if (before.quantity <= 0 && variant.quantity > 0) {
      events.push({ type: "restocked", variant, from: before.quantity });
    } else if (before.quantity > 0 && variant.quantity <= 0) {
      events.push({ type: "soldOut", variant });
    }
  }

  for (const variant of previous.variants) {
    if (!currentKeys.has(variant.key)) {
      events.push({ type: "variantRemoved", variant });
    }
  }
  return events;
}
