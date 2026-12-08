import type { ProductSnapshot, VariantStock } from "src/types.js";
import { sliceJsonObject } from "src/source/extractProductJson.js";

/** @deprecated T13 移除；改用 `src/source/extractProductJson.ts` */
export { sliceJsonObject };

/** Shopline 商品頁把商品資料嵌在這段 inline script 之後 */
const PRODUCT_MARKER = "app.value('product', ";

interface ShoplineVariation {
  key: string;
  quantity: number;
  fields_translations?: Record<string, string[]>;
}

interface ShoplineProduct {
  title_translations?: Record<string, string>;
  available_start_time?: string | null;
  variations?: ShoplineVariation[];
}

/** 解析商品頁 HTML，取出開賣時間與各規格庫存 */
export function parseProduct(html: string): ProductSnapshot {
  const markerIndex = html.indexOf(PRODUCT_MARKER);
  if (markerIndex === -1) {
    throw new Error("找不到商品資料（可能被導到 site busy 頁或頁面改版）");
  }
  const product = JSON.parse(sliceJsonObject(html, markerIndex + PRODUCT_MARKER.length)) as ShoplineProduct;

  if (!Array.isArray(product.variations)) {
    throw new Error("商品資料缺少 variations");
  }
  const variants: VariantStock[] = product.variations.map((variation) => {
    if (typeof variation.quantity !== "number") {
      throw new Error(`規格 ${variation.key} 缺少 quantity`);
    }
    const fields = variation.fields_translations?.["zh-hant"] ?? [];
    return {
      key: variation.key,
      name: fields.filter(Boolean).join(" / ") || variation.key,
      quantity: variation.quantity,
    };
  });

  return {
    title: product.title_translations?.["zh-hant"] ?? "",
    availableStartTime: product.available_start_time ?? null,
    variants,
  };
}
