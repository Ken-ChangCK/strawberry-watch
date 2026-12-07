import { chromium } from "playwright";

/** 頁面載入逾時 (毫秒) */
const PAGE_TIMEOUT = 45_000;

/** 用真實瀏覽器取得商品頁原始 HTML（純 HTTP 請求會被導到 site busy 頁） */
export async function fetchPageHtml(url: string): Promise<string> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-TW" });
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT });
    if (!response) throw new Error("沒有收到回應");
    if (!response.ok()) throw new Error(`HTTP ${response.status()}`);
    return await response.text();
  } finally {
    await browser.close();
  }
}
