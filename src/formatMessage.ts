import type { WatchEvent } from "src/types.js";

/** 通知與紀錄使用的時區 */
const DISPLAY_TIME_ZONE = "Asia/Taipei";

/** 把 ISO 時間轉成台灣時間顯示，例如 `12/7（日）18:00` */
export function formatTaipeiTime(iso: string | null): string {
  if (!iso) return "未設定";
  const date = new Date(iso);
  const datePart = new Intl.DateTimeFormat("zh-TW", {
    timeZone: DISPLAY_TIME_ZONE,
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(date);
  const timePart = new Intl.DateTimeFormat("zh-TW", {
    timeZone: DISPLAY_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const valueOf = (type: string) => datePart.find((part) => part.type === type)?.value ?? "";
  const weekday = valueOf("weekday").replace("週", "");
  return `${valueOf("month")}/${valueOf("day")}（${weekday}）${timePart}`;
}

/** 事件是否值得推播（售完、規格下架只記錄不推播） */
export function shouldNotify(event: WatchEvent): boolean {
  return event.type !== "soldOut" && event.type !== "variantRemoved";
}

/** 產生單一事件的通知文字 */
export function formatEvent(event: WatchEvent): string {
  switch (event.type) {
    case "baseline": {
      const { snapshot } = event;
      const inStock = snapshot.variants.filter((variant) => variant.quantity > 0);
      return [
        `👀 開始監控：${snapshot.title}`,
        `開賣時間：${formatTaipeiTime(snapshot.availableStartTime)}`,
        `取貨日：${snapshot.variants.length} 個，有貨 ${inStock.length} 個`,
      ].join("\n");
    }
    case "saleScheduleChanged":
      return `📅 開賣時間更新：${formatTaipeiTime(event.from)} → ${formatTaipeiTime(event.to)}`;
    case "newVariant":
      return `🆕 新取貨日上架：${event.variant.name}（剩 ${event.variant.quantity}）`;
    case "restocked":
      return `🍓 有貨！${event.variant.name} 剩 ${event.variant.quantity}`;
    case "soldOut":
      return `售完：${event.variant.name}`;
    case "variantRemoved":
      return `取貨日下架：${event.variant.name}`;
  }
}
