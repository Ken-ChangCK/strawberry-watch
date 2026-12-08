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
