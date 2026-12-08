/**
 * 觀測失敗的分類：
 * - `blocked`：被導到 site busy 頁，或頁面中找不到商品資料
 * - `schemaMismatch`：商品 JSON 不符合預期格式（可能是店家或平台改版）
 * - `network`：逾時、連線失敗或非預期的 HTTP 狀態
 * - `notifyFailed`：Telegram 發送失敗
 */
export type ObservationErrorKind = "blocked" | "schemaMismatch" | "network" | "notifyFailed";

/** 帶分類的觀測錯誤 */
export class ObservationError extends Error {
  readonly kind: ObservationErrorKind;
  /** 失敗時已取得的原始商品 JSON（只有 `schemaMismatch` 會有，用於隔離保存） */
  readonly raw?: unknown;

  constructor(kind: ObservationErrorKind, message: string, options?: { raw?: unknown; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = "ObservationError";
    this.kind = kind;
    this.raw = options?.raw;
  }
}

/** 判斷是否為指定分類的觀測錯誤 */
export function isObservationError(error: unknown, kind?: ObservationErrorKind): error is ObservationError {
  return error instanceof ObservationError && (kind === undefined || error.kind === kind);
}
