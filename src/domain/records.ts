import type { ObservationErrorKind } from "src/domain/errors.js";

/**
 * 觀測的觸發方式：
 * - `external`：外部排程（cron-job.org）呼叫 `workflow_dispatch`
 * - `schedule`：GitHub 原生排程（備援）
 * - `manual`：手動觸發或本機執行
 * - `salePoll`：開賣時段加速迴圈中的觀測
 */
export type RunTrigger = "external" | "schedule" | "manual" | "salePoll";

/** 一次成功觀測：還原時間軸用（replay 依此順序讀取快照） */
export interface ObservationRecord {
  observedAt: string;
  /** 快照 content hash */
  hash: string;
  runId: string;
}

/** 每次觀測的系統層紀錄（成功與失敗都寫） */
export interface RunRecord {
  /** 本系統的 run id（同一個 GitHub job 的加速迴圈內，每次觀測各自一個） */
  runId: string;
  /** GitHub Actions run id；本機執行時為 null */
  githubRunId: string | null;
  trigger: RunTrigger;
  startedAt: string;
  durationMs: number;
  outcome: "success" | "error";
  /** 失敗分類；成功時為 null */
  errorKind: ObservationErrorKind | null;
  /** 失敗訊息（不得含 token、chat id 等敏感資料）；成功時為 null */
  errorMessage: string | null;
  /** 成功觀測的快照 hash；失敗時為 null */
  snapshotHash: string | null;
}

/** 已成功發送的通知，`key` 為冪等鍵，例如 `reminder:<startTime>:60`、`event:<eventId>` */
export interface NotificationRecord {
  key: string;
  sentAt: string;
  runId: string;
  /** 是否為靜音通知 */
  silent: boolean;
}

/** cron 延遲實驗的一筆觸發紀錄 */
export interface CronProbeRecord {
  /** 觸發的 cron 表達式（`github.event.schedule`） */
  schedule: string;
  /** job 實際開始時間 */
  startedAt: string;
  githubRunId: string | null;
}

/** 隔離保存的格式不符資料 */
export interface QuarantineEntry {
  observedAt: string;
  reason: string;
  raw: unknown;
}
