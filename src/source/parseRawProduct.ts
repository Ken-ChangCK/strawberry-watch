import { ObservationError } from "src/domain/errors.js";
import type { ProductView } from "src/domain/types.js";
import { shoplineProductSchema } from "src/source/productSchema.js";

/** 顯示用語系 */
const DISPLAY_LOCALE = "zh-hant";

/** schemaMismatch 訊息最多列出的問題數 */
const MAX_REPORTED_ISSUES = 5;

/**
 * 驗證原始商品 JSON 並轉成 `ProductView`。
 * 不符合 schema 時拋出 `schemaMismatch`，並附上原始 JSON 供隔離保存。
 */
export function parseRawProduct(raw: unknown): ProductView {
  const result = shoplineProductSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .slice(0, MAX_REPORTED_ISSUES)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    throw new ObservationError("schemaMismatch", `商品資料格式不符：${issues.join("；")}`, { raw });
  }

  const product = result.data;
  return {
    title: product.title_translations[DISPLAY_LOCALE] ?? "",
    availableStartTime: product.available_start_time ?? null,
    availableEndTime: product.available_end_time ?? null,
    schedulePublishAt: product.schedule_publish_at ?? null,
    status: product.status,
    maxOrderQuantity: product.max_order_quantity ?? null,
    priceCents: product.price?.cents ?? null,
    summary: product.summary_translations?.[DISPLAY_LOCALE] ?? null,
    variants: product.variations.map((variation) => {
      const fields = variation.fields_translations?.[DISPLAY_LOCALE] ?? [];
      return {
        key: variation.key,
        name: fields.filter(Boolean).join(" / ") || variation.key,
        quantity: variation.quantity,
        priceCents: variation.price?.cents ?? null,
      };
    }),
  };
}
