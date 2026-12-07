/** 單一取貨日規格的庫存 */
export interface VariantStock {
  /** Shopline variation key */
  key: string;
  /** 規格名稱，例如 `12/9 / 5` */
  name: string;
  /** 剩餘數量 */
  quantity: number;
}

/** 一次抓取到的商品狀態 */
export interface ProductSnapshot {
  title: string;
  /** 開賣時間 (ISO 8601)，未設定為 null */
  availableStartTime: string | null;
  variants: VariantStock[];
}

/** 持久化在 data/state.json 的狀態 */
export interface WatchState {
  /** 上一次成功抓取的商品狀態，首次執行為 null */
  snapshot: ProductSnapshot | null;
  /** 連續失敗次數 */
  consecutiveErrors: number;
  /** 是否已發出異常告警（避免重複告警） */
  errorAlerted: boolean;
}

/** 比對前後狀態後產生的事件 */
export type WatchEvent =
  | { type: "baseline"; snapshot: ProductSnapshot }
  | { type: "saleScheduleChanged"; from: string | null; to: string | null }
  | { type: "newVariant"; variant: VariantStock }
  | { type: "restocked"; variant: VariantStock; from: number }
  | { type: "soldOut"; variant: VariantStock }
  | { type: "variantRemoved"; variant: VariantStock };
