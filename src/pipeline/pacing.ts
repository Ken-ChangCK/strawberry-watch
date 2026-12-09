import type { ObservationErrorKind } from "src/domain/errors.js";

/** 開賣時段的正常觀測間隔 (毫秒) */
export const SALE_POLL_INTERVAL_MS = 20_000;

/** 開賣時段連續失敗時的最長間隔 (毫秒) */
export const SALE_BACKOFF_MAX_MS = 60_000;

/** 平常時段 `network` 錯誤的重試等待 (毫秒)，只重試 1 次 */
export const NORMAL_NETWORK_RETRY_DELAY_MS = 10_000;

/**
 * 開賣時段下一次觀測前的等待時間：不做立即重試，連續失敗時依序拉長為 20 → 40 → 60 秒（上限 60 秒）。
 * @param consecutiveFailures 目前連續觀測失敗的次數；成功後為 0
 */
export function saleDelayMs(consecutiveFailures: number): number {
  return Math.min(SALE_POLL_INTERVAL_MS * (consecutiveFailures + 1), SALE_BACKOFF_MAX_MS);
}

/** 平常時段失敗後的重試等待；只有 `network` 錯誤會重試，其餘回傳 null */
export function normalRetryDelayMs(errorKind: ObservationErrorKind | null): number | null {
  return errorKind === "network" ? NORMAL_NETWORK_RETRY_DELAY_MS : null;
}
