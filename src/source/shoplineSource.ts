import { type Browser, type BrowserContext, chromium } from "playwright";
import { ObservationError } from "src/domain/errors.js";
import { extractProductJson } from "src/source/extractProductJson.js";

/** 頁面載入逾時 (毫秒) */
const PAGE_TIMEOUT_MS = 45_000;

/** 被平台限流時回傳的 HTTP 狀態，視為 `blocked` 而非網路錯誤 */
const RATE_LIMITED_STATUS = 429;

/** 瀏覽器語系，與一般台灣使用者相同 */
const BROWSER_LOCALE = "zh-TW";

/** 一次觀測取得的原始商品資料 */
export interface RawProductResult {
  /** 未經修改的商品 JSON */
  raw: unknown;
}

/** 可跨多次觀測重用同一個瀏覽器的來源；用完必須 `close()` */
export interface ShoplineSession {
  fetchRawProduct(url: string): Promise<RawProductResult>;
  close(): Promise<void>;
}

/**
 * 建立 Shopline 來源 session：第一次觀測時啟動瀏覽器，之後每次觀測開新分頁並在結束時關閉。
 * 瀏覽器意外斷線時，下一次觀測會重新啟動。
 *
 * 用真實瀏覽器是因為純 HTTP 請求會被導到 site busy 頁；拿到原始 HTML 後即關閉分頁，不等待渲染。
 *
 * 失敗時拋出 `ObservationError`：
 * - 逾時、連線失敗、非 2xx（429 除外）→ `network`
 * - 429、找不到商品資料 → `blocked`
 */
export function createShoplineSession(): ShoplineSession {
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;

  async function getContext(): Promise<BrowserContext> {
    if (!browser || !context || !browser.isConnected()) {
      browser = await chromium.launch();
      context = await browser.newContext({ locale: BROWSER_LOCALE });
    }
    return context;
  }

  return {
    async fetchRawProduct(url) {
      const page = await (await getContext()).newPage();
      try {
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
        await page.close();
      }
    },
    async close() {
      await browser?.close();
      browser = null;
      context = null;
    },
  };
}

/** 單次觀測：開一個瀏覽器、抓一次、關閉 */
export async function fetchRawProduct(url: string): Promise<RawProductResult> {
  const session = createShoplineSession();
  try {
    return await session.fetchRawProduct(url);
  } finally {
    await session.close();
  }
}
