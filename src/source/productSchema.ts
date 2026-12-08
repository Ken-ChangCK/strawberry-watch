import { z } from "zod";

/** Shopline 的多語系文字，例如 `{ "zh-hant": "草莓大福8入" }` */
const translationsSchema = z.record(z.string(), z.string());

/** 可為 null 或缺少的 ISO 8601 時間 */
const optionalDateTimeSchema = z.iso.datetime().nullish();

const priceSchema = z.looseObject({ cents: z.number().int() });

const variationSchema = z.looseObject({
  key: z.string().min(1),
  quantity: z.number().int(),
  fields_translations: z.record(z.string(), z.array(z.string())).optional(),
  price: priceSchema.nullish(),
});

/**
 * 只驗證本系統依賴的欄位；其餘欄位以 loose object 保留，原始 JSON 照樣封存。
 */
export const shoplineProductSchema = z.looseObject({
  title_translations: translationsSchema,
  available_start_time: optionalDateTimeSchema,
  available_end_time: optionalDateTimeSchema,
  schedule_publish_at: optionalDateTimeSchema,
  status: z.string(),
  max_order_quantity: z.number().int().nullish(),
  price: priceSchema.nullish(),
  summary_translations: translationsSchema.nullish(),
  variations: z.array(variationSchema),
});

export type ShoplineProduct = z.infer<typeof shoplineProductSchema>;
