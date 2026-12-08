import type { TrackedFieldName, TrackedFields, WatchEvent } from "src/domain/types.js";

/** 通知與紀錄使用的時區 */
const DISPLAY_TIME_ZONE = "Asia/Taipei";

/** 追蹤欄位的顯示名稱 */
const FIELD_LABELS: Record<TrackedFieldName, string> = {
  title: "標題",
  maxOrderQuantity: "每單上限",
  priceCents: "售價",
  schedulePublishAt: "排程上下架時間",
  status: "商品狀態",
  summaryHash: "商品公告",
};

/** 把 ISO 時間轉成台灣時間顯示，例如 `12/7（一）18:00` */
export function formatTaipeiTime(iso: string | null): string {
  if (!iso) return "未設定";
  const date = new Date(iso);
  const dateParts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: DISPLAY_TIME_ZONE,
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(date);
  const time = new Intl.DateTimeFormat("zh-TW", {
    timeZone: DISPLAY_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const valueOf = (type: string) => dateParts.find((part) => part.type === type)?.value ?? "";
  return `${valueOf("month")}/${valueOf("day")}（${valueOf("weekday").replace("週", "")}）${time}`;
}

function formatFieldValue(field: TrackedFieldName, value: TrackedFields[TrackedFieldName]): string {
  if (value === null) return "未設定";
  // Shopline 的 TWD `cents` 欄位實際上就是元（例如 cents 650 = NT$650）
  if (field === "priceCents") return `NT$${value}`;
  if (field === "schedulePublishAt") return formatTaipeiTime(String(value));
  return String(value);
}

/** 開賣結束時間已設定時顯示起訖，否則只顯示開賣時間 */
function formatSaleLine(startTime: string | null, endTime: string | null): string {
  return endTime
    ? `開賣時段：${formatTaipeiTime(startTime)} – ${formatTaipeiTime(endTime)}`
    : `開賣時間：${formatTaipeiTime(startTime)}`;
}

/** 事件的通知文字；不需要通知的事件回傳 null */
export function formatEventMessage(event: WatchEvent): string | null {
  switch (event.type) {
    case "snapshotBaseline": {
      const inStock = event.variants.filter((variant) => variant.quantity > 0).length;
      const saleLine = formatSaleLine(event.availableStartTime, event.availableEndTime);
      return [`👀 開始監控：${event.title}`, saleLine, `取貨日：${event.variants.length} 個，有貨 ${inStock} 個`].join("\n");
    }
    case "saleScheduleChanged":
      return `📅 開賣時間更新：${formatTaipeiTime(event.from)} → ${formatTaipeiTime(event.to)}`;
    case "saleEndChanged":
      return `🕕 開賣結束時間更新：${formatTaipeiTime(event.from)} → ${formatTaipeiTime(event.to)}`;
    case "variantAdded":
      return `🆕 新取貨日上架：${event.variant.name}（剩 ${event.variant.quantity}）`;
    case "variantQuantityChanged":
      return event.from <= 0 && event.to > 0 ? `🍓 有貨！${event.variant.name} 剩 ${event.to}` : null;
    case "productFieldChanged":
      if (event.field === "summaryHash") return "✏️ 商品公告內容已變更";
      return `✏️ ${FIELD_LABELS[event.field]}變更：${formatFieldValue(event.field, event.from)} → ${formatFieldValue(event.field, event.to)}`;
    case "variantRemoved":
      return null;
  }
}

/** 連續失敗告警 */
export function formatErrorAlert(failureCount: number, lastErrorKind: string, lastErrorMessage: string): string {
  return `⚠️ 監控連續失敗 ${failureCount} 次\n最近一次：${lastErrorKind}｜${lastErrorMessage}`;
}

/** 恢復通知 */
export function formatRecovered(failureCount: number): string {
  return `✅ 監控恢復正常（先前連續失敗 ${failureCount} 次）`;
}

export interface ReminderContent {
  startTime: string;
  endTime: string | null;
  minutesLeft: number;
  variants: ReadonlyArray<{ name: string; quantity: number }>;
}

/** 開賣前提醒：倒數、開賣時間（或時段）、本批取貨日與數量 */
export function formatReminder(content: ReminderContent): string {
  const inStock = content.variants.filter((variant) => variant.quantity > 0).length;
  return [
    `⏰ 開賣倒數 ${content.minutesLeft} 分鐘`,
    formatSaleLine(content.startTime, content.endTime),
    `本批取貨日：${content.variants.length} 個，有貨 ${inStock} 個`,
    ...content.variants.map((variant) => `- ${variant.name}：${variant.quantity}`),
  ].join("\n");
}

/** 開賣時段內網站壅塞 */
export function formatCongestion(): string {
  return "🚧 網站壅塞中，請手動刷新";
}

/** 壅塞後恢復 */
export function formatCongestionRecovered(): string {
  return "✅ 網站恢復回應";
}
