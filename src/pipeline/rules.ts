import type { RunRecord } from "src/domain/records.js";
import type { ProjectedState, WatchEvent } from "src/domain/types.js";
import {
  formatCongestion,
  formatCongestionRecovered,
  formatErrorAlert,
  formatEventMessage,
  formatRecovered,
  formatReminder,
} from "src/pipeline/messages.js";
import { projectState } from "src/pipeline/projectState.js";
import { isInSaleWindow, MS_PER_MINUTE, REMINDER_OFFSETS_MINUTES } from "src/pipeline/saleWindow.js";

/** 連續觀測失敗幾次才告警 */
export const ERROR_ALERT_THRESHOLD = 3;

/** 規則產生的一則通知，`key` 為冪等鍵 */
export interface PlannedNotification {
  key: string;
  text: string;
  silent: boolean;
}

export interface NotificationRuleInput {
  /** 全部事件（含本輪新增），未發送過的可通知事件都會被規劃 */
  events: readonly WatchEvent[];
  /** 全部執行紀錄（含本輪），依時間排序 */
  runs: readonly RunRecord[];
  /** 已成功發送的冪等鍵 */
  sentKeys: ReadonlySet<string>;
  /** data 目錄已有舊版狀態（遷移後首次執行不重發開始監控） */
  hasLegacyState: boolean;
  /** 規劃時的現在時間（由呼叫端注入，規則不讀系統時鐘） */
  now: Date;
}

/**
 * 依事件、執行紀錄與現在時間規劃要發送的通知（純函數）。
 * - 事件：`event:<eventId>`，每個事件最多發一次；通知失敗時下一輪會重新規劃
 * - 開賣前提醒：`reminder:<開賣時間>:<分鐘>`，只發最近一個已到的提醒點；已過開賣時間不補發
 * - 有貨通知：只在當時的開賣時間已到時發送；開賣前的數量變化只記錄
 * - 壅塞：`congestion:<開賣時間>`（響鈴）；恢復：`congestionRecovered:<開賣時間>`（靜音）
 * - 連續失敗：`errorAlert:<第一次失敗的 runId>`；恢復：`recovered:<同一個 runId>`
 */
export function planNotifications(input: NotificationRuleInput): PlannedNotification[] {
  const planned: PlannedNotification[] = [];
  const push = (notification: PlannedNotification) => {
    if (!input.sentKeys.has(notification.key)) planned.push(notification);
  };

  // 依事件順序追蹤當時的開賣時間，判斷數量變化是否發生在開賣後
  let saleStartTime: string | null = null;
  for (const event of input.events) {
    if (event.type === "snapshotBaseline") saleStartTime = event.availableStartTime;
    if (event.type === "saleScheduleChanged") saleStartTime = event.to;
    if (event.type === "snapshotBaseline" && input.hasLegacyState) continue;
    if (isRestock(event) && isBeforeSale(event.observedAt, saleStartTime)) continue;
    const text = formatEventMessage(event);
    if (text) push({ key: `event:${event.id}`, text, silent: isSilentEvent(event) });
  }

  const state = projectState(input.events);
  const reminder = planReminder(state, input.now);
  if (reminder) push(reminder);
  for (const notification of planCongestion(state, input.runs, input.sentKeys, input.now)) push(notification);

  const trailing = findFailureStreak(input.runs, input.runs.length - 1);
  if (trailing.count >= ERROR_ALERT_THRESHOLD) {
    const last = input.runs[input.runs.length - 1];
    push({
      key: `errorAlert:${trailing.firstRunId}`,
      text: formatErrorAlert(trailing.count, last.errorKind ?? "unknown", last.errorMessage ?? ""),
      silent: false,
    });
  } else if (trailing.count === 0) {
    // 略過結尾連續的成功，找出最近一段失敗
    let index = input.runs.length - 1;
    while (index >= 0 && !isObservationFailure(input.runs[index])) index--;
    const previous = findFailureStreak(input.runs, index);
    if (previous.count >= ERROR_ALERT_THRESHOLD && input.sentKeys.has(`errorAlert:${previous.firstRunId}`)) {
      push({ key: `recovered:${previous.firstRunId}`, text: formatRecovered(previous.count), silent: false });
    }
  }
  return planned;
}

/** 資訊性事件（開賣時間、開賣結束時間、欄位變動）為靜音通知 */
function isSilentEvent(event: WatchEvent): boolean {
  return event.type === "saleScheduleChanged" || event.type === "saleEndChanged" || event.type === "productFieldChanged";
}

/** 取貨日數量從 0 變成大於 0 */
function isRestock(event: WatchEvent): boolean {
  return event.type === "variantQuantityChanged" && event.from <= 0 && event.to > 0;
}

/** 已排定開賣時間且尚未開賣；沒有開賣時間時視為隨時可買 */
function isBeforeSale(observedAt: string, saleStartTime: string | null): boolean {
  return saleStartTime !== null && Date.parse(observedAt) < Date.parse(saleStartTime);
}

/** 開賣前提醒：只發最近一個已到的提醒點（較早的提醒點錯過就不補） */
function planReminder(state: ProjectedState, now: Date): PlannedNotification | null {
  const startTime = state.availableStartTime;
  if (!startTime) return null;
  const msLeft = Date.parse(startTime) - now.getTime();
  if (msLeft <= 0) return null;
  const dueOffsets = REMINDER_OFFSETS_MINUTES.filter((offset) => msLeft <= offset * MS_PER_MINUTE);
  if (dueOffsets.length === 0) return null;
  const offset = Math.min(...dueOffsets);
  return {
    key: `reminder:${startTime}:${offset}`,
    text: formatReminder({
      startTime,
      endTime: state.availableEndTime,
      minutesLeft: Math.round(msLeft / MS_PER_MINUTE),
      variants: Object.values(state.variants),
    }),
    silent: false,
  };
}

/**
 * 壅塞通知：sale window 內最新一次觀測被擋時通知一次；
 * 通知過且最新一次觀測成功時發靜音的恢復通知。
 */
function planCongestion(
  state: ProjectedState,
  runs: readonly RunRecord[],
  sentKeys: ReadonlySet<string>,
  now: Date,
): PlannedNotification[] {
  const startTime = state.availableStartTime;
  const latest = runs[runs.length - 1];
  if (!startTime || !latest) return [];
  const congestionKey = `congestion:${startTime}`;
  if (latest.outcome === "error" && latest.errorKind === "blocked") {
    return isInSaleWindow(startTime, now) ? [{ key: congestionKey, text: formatCongestion(), silent: false }] : [];
  }
  if (latest.outcome === "success" && sentKeys.has(congestionKey)) {
    return [{ key: `congestionRecovered:${startTime}`, text: formatCongestionRecovered(), silent: true }];
  }
  return [];
}

/** 觀測失敗（通知失敗不算，因為觀測本身成功） */
function isObservationFailure(run: RunRecord): boolean {
  return run.outcome === "error" && run.errorKind !== "notifyFailed";
}

/** 從 `endIndex` 往前數連續的觀測失敗 */
function findFailureStreak(runs: readonly RunRecord[], endIndex: number): { count: number; firstRunId: string | null } {
  let index = endIndex;
  while (index >= 0 && isObservationFailure(runs[index])) index--;
  const count = endIndex - index;
  return { count, firstRunId: count > 0 ? runs[index + 1].runId : null };
}
