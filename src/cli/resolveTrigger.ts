import type { RunTrigger } from "src/domain/records.js";

/** workflow_dispatch 時由外部排程帶入的 input 值 */
const EXTERNAL_TRIGGER_INPUT = "external";

/**
 * 由 GitHub Actions 環境變數判斷觸發方式：
 * - `GITHUB_EVENT_NAME=schedule` → `schedule`
 * - `workflow_dispatch` 且 `TRIGGER=external` → `external`
 * - 其他（含手動觸發、本機執行）→ `manual`
 */
export function resolveTrigger(env: Record<string, string | undefined>): RunTrigger {
  if (env.GITHUB_EVENT_NAME === "schedule") return "schedule";
  if (env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.TRIGGER === EXTERNAL_TRIGGER_INPUT) return "external";
  return "manual";
}
