import {
  EVENT_SCHEMA_VERSION,
  type ObservedSnapshot,
  type ProductView,
  type TrackedFieldName,
  type TrackedFields,
  type WatchEvent,
  type WatchEventType,
} from "src/domain/types.js";
import { sha256 } from "src/pipeline/normalize.js";

/** 比對的情境資訊 */
export interface DiffContext {
  /** 這次觀測的時間 (ISO 8601) */
  observedAt: string;
}

/** 摘要 hash 只取前段，足以辨識變更且事件較易閱讀 */
const SUMMARY_HASH_LENGTH = 16;

/** 依事件輸出順序排列的追蹤欄位 */
const TRACKED_FIELD_NAMES: TrackedFieldName[] = [
  "title",
  "maxOrderQuantity",
  "priceCents",
  "schedulePublishAt",
  "status",
  "summaryHash",
];

/** 商品摘要的 hash；沒有摘要時為 null */
export function hashSummary(summary: string | null): string | null {
  return summary === null ? null : sha256(summary).slice(0, SUMMARY_HASH_LENGTH);
}

/** 從 ProductView 取出追蹤欄位 */
export function toTrackedFields(product: ProductView): TrackedFields {
  return {
    title: product.title,
    maxOrderQuantity: product.maxOrderQuantity,
    priceCents: product.priceCents,
    schedulePublishAt: product.schedulePublishAt,
    status: product.status,
    summaryHash: hashSummary(product.summary),
  };
}

type EventPayload = WatchEvent extends infer Event
  ? Event extends WatchEvent
    ? Omit<Event, "schemaVersion" | "id" | "observedAt" | "fromHash" | "toHash">
    : never
  : never;

/**
 * 比對兩個連續快照，產生領域事件（純函數）。
 * - `previous` 為 null 時只產生 `snapshotBaseline`
 * - 事件順序：開賣時間 → 開賣結束時間 → 追蹤欄位 → 新增取貨日 → 數量變化 → 移除取貨日
 * - 事件 id 由觀測時間、前後 hash、類型與主體 key 算出：replay 時相同；
 *   同一組前後 hash 在不同時間重複出現（例如釋出 → 售完 → 再釋出）時也不會撞 id
 */
export function diffSnapshots(previous: ObservedSnapshot | null, current: ObservedSnapshot, context: DiffContext): WatchEvent[] {
  const fromHash = previous?.hash ?? null;
  const withMeta = (payload: EventPayload, subjectKey: string): WatchEvent =>
    ({
      schemaVersion: EVENT_SCHEMA_VERSION,
      id: computeEventId(context.observedAt, fromHash, current.hash, payload.type, subjectKey),
      observedAt: context.observedAt,
      fromHash,
      toHash: current.hash,
      ...payload,
    }) as WatchEvent;

  if (!previous) {
    return [
      withMeta(
        {
          type: "snapshotBaseline",
          title: current.product.title,
          availableStartTime: current.product.availableStartTime,
          availableEndTime: current.product.availableEndTime,
          fields: toTrackedFields(current.product),
          variants: current.product.variants.map((variant) => ({ ...variant })),
        },
        "",
      ),
    ];
  }
  if (previous.hash === current.hash) return [];

  const events: WatchEvent[] = [];
  const before = previous.product;
  const after = current.product;

  if (before.availableStartTime !== after.availableStartTime) {
    events.push(withMeta({ type: "saleScheduleChanged", from: before.availableStartTime, to: after.availableStartTime }, ""));
  }
  if (before.availableEndTime !== after.availableEndTime) {
    events.push(withMeta({ type: "saleEndChanged", from: before.availableEndTime, to: after.availableEndTime }, ""));
  }

  const fieldsBefore = toTrackedFields(before);
  const fieldsAfter = toTrackedFields(after);
  for (const field of TRACKED_FIELD_NAMES) {
    if (fieldsBefore[field] !== fieldsAfter[field]) {
      events.push(withMeta({ type: "productFieldChanged", field, from: fieldsBefore[field], to: fieldsAfter[field] }, field));
    }
  }

  const beforeByKey = new Map(before.variants.map((variant) => [variant.key, variant]));
  const afterKeys = new Set(after.variants.map((variant) => variant.key));

  for (const variant of after.variants) {
    if (!beforeByKey.has(variant.key)) {
      events.push(withMeta({ type: "variantAdded", variant: { ...variant } }, variant.key));
    }
  }
  for (const variant of after.variants) {
    const old = beforeByKey.get(variant.key);
    if (old && old.quantity !== variant.quantity) {
      events.push(
        withMeta(
          {
            type: "variantQuantityChanged",
            variant: { key: variant.key, name: variant.name },
            from: old.quantity,
            to: variant.quantity,
          },
          variant.key,
        ),
      );
    }
  }
  for (const variant of before.variants) {
    if (!afterKeys.has(variant.key)) {
      events.push(
        withMeta(
          { type: "variantRemoved", variant: { key: variant.key, name: variant.name }, lastQuantity: variant.quantity },
          variant.key,
        ),
      );
    }
  }
  return events;
}

function computeEventId(
  observedAt: string,
  fromHash: string | null,
  toHash: string,
  type: WatchEventType,
  subjectKey: string,
): string {
  return sha256([observedAt, fromHash ?? "", toHash, type, subjectKey].join("\n"));
}
