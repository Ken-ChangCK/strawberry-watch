/** 一分鐘的毫秒數 */
export const MS_PER_MINUTE = 60_000;

/** 開賣前提醒的時間點（開賣前幾分鐘），由早到晚 */
export const REMINDER_OFFSETS_MINUTES = [60, 15] as const;

/** sale window 從開賣前幾分鐘開始 */
export const SALE_WINDOW_BEFORE_MINUTES = 30;

/** sale window 到開賣後幾分鐘結束 */
export const SALE_WINDOW_AFTER_MINUTES = 30;

export interface SaleWindow {
  start: Date;
  end: Date;
}

/** 以開賣時間計算 sale window（前後各 30 分鐘，含兩端） */
export function getSaleWindow(saleStartTime: string): SaleWindow {
  const startMs = Date.parse(saleStartTime);
  return {
    start: new Date(startMs - SALE_WINDOW_BEFORE_MINUTES * MS_PER_MINUTE),
    end: new Date(startMs + SALE_WINDOW_AFTER_MINUTES * MS_PER_MINUTE),
  };
}

export function isInSaleWindow(saleStartTime: string, now: Date): boolean {
  const window = getSaleWindow(saleStartTime);
  return now.getTime() >= window.start.getTime() && now.getTime() <= window.end.getTime();
}
