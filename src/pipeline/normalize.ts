import { createHash } from "node:crypto";

/**
 * 計算 content hash 時要排除的易變欄位（以 `.` 分隔的路徑，`*` 代表任一陣列元素）。
 * 只影響去重，封存的原始 JSON 不受影響。
 * 2026-12-08 比對相隔 13 小時的兩份快照，所有欄位值相同，因此目前為空。
 * @example
 * ["wish_list_items", "variations.*.updated_at"]
 */
export const VOLATILE_FIELDS: readonly string[] = [];

function isExcluded(path: string[], volatileFields: readonly string[]): boolean {
  return volatileFields.some((field) => {
    const segments = field.split(".");
    return segments.length === path.length && segments.every((segment, index) => segment === "*" || segment === path[index]);
  });
}

function toCanonicalValue(value: unknown, path: string[], volatileFields: readonly string[]): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => toCanonicalValue(item, [...path, String(index)], volatileFields));
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key, child]) => child !== undefined && !isExcluded([...path, key], volatileFields))
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, child]) => [key, toCanonicalValue(child, [...path, key], volatileFields)]);
    return Object.fromEntries(entries);
  }
  return value;
}

/** 正規化成穩定的 JSON 字串：遞迴排序 key、排除易變欄位、保留陣列順序 */
export function canonicalize(value: unknown, volatileFields: readonly string[] = VOLATILE_FIELDS): string {
  return JSON.stringify(toCanonicalValue(value, [], volatileFields));
}

/** 原始商品 JSON 的 content hash（SHA-256 hex），用於快照去重 */
export function computeContentHash(raw: unknown, volatileFields: readonly string[] = VOLATILE_FIELDS): string {
  return sha256(canonicalize(raw, volatileFields));
}

/** SHA-256 hex */
export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
