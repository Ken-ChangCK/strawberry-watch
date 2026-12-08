import type { RunRecord } from "src/domain/records.js";
import type { WatchEvent } from "src/domain/types.js";
import { formatErrorAlert, formatEventMessage, formatRecovered } from "src/pipeline/messages.js";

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
}

/**
 * 依事件與執行紀錄規劃要發送的通知（純函數）。
 * - 事件：`event:<eventId>`，每個事件最多發一次；通知失敗時下一輪會重新規劃
 * - 連續失敗：`errorAlert:<第一次失敗的 runId>`；恢復：`recovered:<同一個 runId>`
 */
export function planNotifications(input: NotificationRuleInput): PlannedNotification[] {
  const planned: PlannedNotification[] = [];
  const push = (notification: PlannedNotification) => {
    if (!input.sentKeys.has(notification.key)) planned.push(notification);
  };

  for (const event of input.events) {
    if (event.type === "snapshotBaseline" && input.hasLegacyState) continue;
    const text = formatEventMessage(event);
    if (text) push({ key: `event:${event.id}`, text, silent: isSilentEvent(event) });
  }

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

/**
 * 資訊性事件改為靜音通知。
 * TODO: T6 依 Spec R4 完成全部分級（開賣時間更新、其餘欄位變動也改靜音）
 */
function isSilentEvent(event: WatchEvent): boolean {
  return event.type === "saleEndChanged" || (event.type === "productFieldChanged" && event.field === "title");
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
