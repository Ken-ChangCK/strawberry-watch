import { chromium } from "playwright";
import { ObservationError } from "src/domain/errors.js";
import { extractProductJson } from "src/source/extractProductJson.js";

/** 頁面載入逾時 (毫秒) */
const PAGE_TIMEOUT_MS = 45_000;

/** 被平台限流時回傳的 HTTP 狀態，視為 `blocked` 而非網路錯誤 */
const RATE_LIMITED_STATUS = 429;

/** 一次觀測取得的原始商品資料 */
export interface RawProductResult {
  /** 未經修改的商品 JSON */
  raw: unknown;
}

/**
 * 用真實瀏覽器開啟 Shopline 商品頁並截出原始商品 JSON。
 * 純 HTTP 請求會被導到 site busy 頁，所以使用 Playwright；拿到原始 HTML 後即關閉，不等待渲染。
 *
 * 失敗時拋出 `ObservationError`：
 * - 逾時、連線失敗、非 2xx（429 除外）→ `network`
 * - 429、找不到商品資料 → `blocked`
 */
export async function fetchRawProduct(url: string): Promise<RawProductResult> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-TW" });
    let html: string;
    try {
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
      if (!response) throw new ObservationError("network", "沒有收到回應");
      if (response.status() === RATE_LIMITED_STATUS) {
        throw new ObservationError("blocked", `HTTP ${RATE_LIMITED_STATUS}`);
      }
      if (!response.ok()) throw new ObservationError("network", `HTTP ${response.status()}`);
      html = await response.text();
    } catch (error) {
      if (error instanceof ObservationError) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new ObservationError("network", `載入失敗：${reason}`, { cause: error });
    }
    return { raw: extractProductJson(html) };
  } finally {
    await browser.close();
  }
}
