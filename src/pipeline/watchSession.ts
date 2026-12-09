import type { RunRecord } from "src/domain/records.js";
import { normalRetryDelayMs, saleDelayMs } from "src/pipeline/pacing.js";
import { projectState } from "src/pipeline/projectState.js";
import { runWatch, type WatchDeps, type WatchResult } from "src/pipeline/runWatch.js";
import { isInSaleWindow, MS_PER_MINUTE } from "src/pipeline/saleWindow.js";

/** 加速迴圈中把資料保存（commit 並 push）的間隔 (毫秒) */
export const PERSIST_INTERVAL_MS = 5 * MS_PER_MINUTE;

/** 一個 job 最長的觀測時長 (毫秒)，需小於 workflow 的 timeout */
export const MAX_SESSION_MS = 75 * MS_PER_MINUTE;

export interface WatchSessionDeps extends WatchDeps {
  /** 等待；測試注入假的 sleep 推進假時鐘 */
  sleep: (ms: number) => Promise<void>;
  /** 保存 data 目錄（例如 commit 並 push 到 data branch）；加速迴圈中定期呼叫，結束時必定呼叫 */
  persist: () => Promise<void>;
}

/**
 * 一個 job 的觀測流程：
 * - 先觀測一次；若現在落在 sale window 內，改為加速迴圈（trigger 標為 `salePoll`），直到 window 結束或改期到 window 外
 * - 加速迴圈依連續失敗次數退避；平常時段 `network` 錯誤重試 1 次
 * - 加速迴圈中約每 5 分鐘 persist 一次，結束時再 persist 一次
 */
export async function runWatchSession(deps: WatchSessionDeps): Promise<WatchResult[]> {
  const log = deps.log ?? console.log;
  const sessionStartMs = deps.now().getTime();
  const results = [await runWatch(deps)];

  if (await isSaleWindowNow(deps)) {
    let failures = isObservationFailure(results[0].run) ? 1 : 0;
    let lastPersistMs = sessionStartMs;
    while (true) {
      await deps.sleep(saleDelayMs(failures));
      if (deps.now().getTime() - sessionStartMs >= MAX_SESSION_MS) {
        log("已達單一 job 觀測時長上限，結束加速迴圈");
        break;
      }
      if (!(await isSaleWindowNow(deps))) break;
      const result = await runWatch({ ...deps, trigger: "salePoll" });
      results.push(result);
      failures = isObservationFailure(result.run) ? failures + 1 : 0;
      if (deps.now().getTime() - lastPersistMs >= PERSIST_INTERVAL_MS) {
        await persistSafely(deps, log);
        lastPersistMs = deps.now().getTime();
      }
    }
  } else {
    const retryDelay = normalRetryDelayMs(results[0].run.errorKind);
    if (retryDelay !== null) {
      await deps.sleep(retryDelay);
      results.push(await runWatch(deps));
    }
  }

  await deps.persist();
  return results;
}

/** 以事件推算的最新開賣時間判斷現在是否在 sale window 內（每輪重新判斷，涵蓋改期） */
async function isSaleWindowNow(deps: WatchSessionDeps): Promise<boolean> {
  const { availableStartTime } = projectState(await deps.store.readEvents());
  return availableStartTime !== null && isInSaleWindow(availableStartTime, deps.now());
}

function isObservationFailure(run: RunRecord): boolean {
  return run.outcome === "error" && run.errorKind !== "notifyFailed";
}

/** 迴圈中的保存失敗只記錄，不中斷觀測；資料仍在本機，下一次保存會一併帶上 */
async function persistSafely(deps: WatchSessionDeps, log: (line: string) => void): Promise<void> {
  try {
    await deps.persist();
  } catch (error) {
    log(`保存資料失敗：${error instanceof Error ? error.message : String(error)}`);
  }
}
