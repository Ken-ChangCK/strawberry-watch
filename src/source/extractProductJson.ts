import { ObservationError } from "src/domain/errors.js";

/** Shopline 商品頁把商品資料嵌在這段 inline script 之後 */
const PRODUCT_MARKER = "app.value('product', ";

/**
 * 從 `start`（必須是 `{`）開始，找出對應的 JSON 物件字串。
 * 會略過字串內的大括號與跳脫字元。
 */
export function sliceJsonObject(text: string, start: number): string {
  if (text[start] !== "{") {
    throw new Error("JSON object must start with '{'");
  }
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (char === "\\") index++;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  throw new Error("Unterminated JSON object");
}

/**
 * 從商品頁 HTML 截出原始商品 JSON，不做任何欄位驗證。
 * 找不到或無法解析時視為 `blocked`（site busy 頁或頁面結構不同）。
 */
export function extractProductJson(html: string): unknown {
  const markerIndex = html.indexOf(PRODUCT_MARKER);
  if (markerIndex === -1) {
    throw new ObservationError("blocked", "找不到商品資料（可能被導到 site busy 頁或頁面改版）");
  }
  try {
    return JSON.parse(sliceJsonObject(html, markerIndex + PRODUCT_MARKER.length)) as unknown;
  } catch (error) {
    throw new ObservationError("blocked", "商品資料無法解析為 JSON", { cause: error });
  }
}
