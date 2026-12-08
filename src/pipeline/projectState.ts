import type { ProjectedState, WatchEvent } from "src/domain/types.js";

/** 尚未有任何事件時的狀態 */
export const EMPTY_STATE: ProjectedState = {
  lastHash: null,
  lastObservedAt: null,
  availableStartTime: null,
  availableEndTime: null,
  fields: null,
  variants: {},
};

/** 套用單一事件，回傳新狀態（不修改輸入） */
export function applyEvent(state: ProjectedState, event: WatchEvent): ProjectedState {
  const next: ProjectedState = {
    ...state,
    lastHash: event.toHash,
    lastObservedAt: event.observedAt,
    variants: { ...state.variants },
  };
  switch (event.type) {
    case "snapshotBaseline":
      next.availableStartTime = event.availableStartTime;
      next.availableEndTime = event.availableEndTime;
      next.fields = { ...event.fields };
      next.variants = Object.fromEntries(
        event.variants.map((variant) => [variant.key, { name: variant.name, quantity: variant.quantity }]),
      );
      break;
    case "saleScheduleChanged":
      next.availableStartTime = event.to;
      break;
    case "saleEndChanged":
      next.availableEndTime = event.to;
      break;
    case "productFieldChanged":
      if (next.fields) next.fields = { ...next.fields, [event.field]: event.to };
      break;
    case "variantAdded":
      next.variants[event.variant.key] = { name: event.variant.name, quantity: event.variant.quantity };
      break;
    case "variantQuantityChanged":
      next.variants[event.variant.key] = { name: event.variant.name, quantity: event.to };
      break;
    case "variantRemoved":
      delete next.variants[event.variant.key];
      break;
  }
  return next;
}

/** 由事件序列推算目前狀態：`events.reduce(applyEvent, EMPTY_STATE)` */
export function projectState(events: readonly WatchEvent[]): ProjectedState {
  return events.reduce(applyEvent, EMPTY_STATE);
}
