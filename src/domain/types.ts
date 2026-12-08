/** 單一取貨日規格 */
export interface VariantView {
  /** Shopline variation key */
  key: string;
  /** 規格名稱，例如 `12/9 / 5` */
  name: string;
  /** 剩餘數量 */
  quantity: number;
  /** 規格售價（以分為單位），未提供時為 null */
  priceCents: number | null;
}

/** 經 schema 驗證後、系統實際使用的商品檢視 */
export interface ProductView {
  title: string;
  /** 開賣時間 (ISO 8601)，未設定為 null */
  availableStartTime: string | null;
  /** 開賣結束時間 (ISO 8601)，未設定為 null */
  availableEndTime: string | null;
  /** 排程上架或下架時間 (ISO 8601)，未設定為 null */
  schedulePublishAt: string | null;
  status: string;
  /** 每筆訂單上限，未設定為 null */
  maxOrderQuantity: number | null;
  /** 商品售價（以分為單位），未提供時為 null */
  priceCents: number | null;
  /** 商品摘要（繁中），店家常在此公告限購或規則；未提供時為 null */
  summary: string | null;
  variants: VariantView[];
}

/** 事件格式版本；事件欄位改版時遞增 */
export const EVENT_SCHEMA_VERSION = 1;

/** 會產生 `productFieldChanged` 的商品欄位 */
export interface TrackedFields {
  /** 繁中標題 */
  title: string;
  maxOrderQuantity: number | null;
  priceCents: number | null;
  schedulePublishAt: string | null;
  status: string;
  /** 商品摘要的 hash（不存全文，避免事件過大） */
  summaryHash: string | null;
}

export type TrackedFieldName = keyof TrackedFields;

/** 所有事件共有的欄位 */
interface EventBase {
  schemaVersion: typeof EVENT_SCHEMA_VERSION;
  /** 確定性 id：由觀測時間、前後快照 hash、事件類型與主體 key 算出，replay 時相同 */
  id: string;
  /** 產生此事件的觀測時間 (ISO 8601) */
  observedAt: string;
  /** 前一個快照的 content hash；baseline 為 null */
  fromHash: string | null;
  /** 這次快照的 content hash */
  toHash: string;
}

/** 取貨日在事件中的識別資訊 */
export interface VariantRef {
  key: string;
  name: string;
}

export type WatchEvent =
  | (EventBase & {
      type: "snapshotBaseline";
      title: string;
      availableStartTime: string | null;
      availableEndTime: string | null;
      fields: TrackedFields;
      variants: VariantView[];
    })
  | (EventBase & { type: "saleScheduleChanged"; from: string | null; to: string | null })
  | (EventBase & { type: "saleEndChanged"; from: string | null; to: string | null })
  | (EventBase & { type: "variantAdded"; variant: VariantView })
  | (EventBase & { type: "variantRemoved"; variant: VariantRef; lastQuantity: number })
  | (EventBase & { type: "variantQuantityChanged"; variant: VariantRef; from: number; to: number })
  | (EventBase & {
      type: "productFieldChanged";
      field: TrackedFieldName;
      from: TrackedFields[TrackedFieldName];
      to: TrackedFields[TrackedFieldName];
    });

export type WatchEventType = WatchEvent["type"];

/** 已觀測到的快照：驗證後的商品與其 content hash */
export interface ObservedSnapshot {
  hash: string;
  product: ProductView;
}

/** 由事件依序推算出的目前狀態（衍生資料） */
export interface ProjectedState {
  /** 最後處理的快照 hash；尚未有任何事件時為 null */
  lastHash: string | null;
  lastObservedAt: string | null;
  availableStartTime: string | null;
  availableEndTime: string | null;
  fields: TrackedFields | null;
  /** 依 variation key 索引的取貨日 */
  variants: Record<string, { name: string; quantity: number }>;
}
