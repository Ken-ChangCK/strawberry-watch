import { ObservationError, type ObservationErrorKind } from "src/domain/errors.js";
import type { RunRecord, RunTrigger } from "src/domain/records.js";
import type { ObservedSnapshot, ProductView, WatchEvent } from "src/domain/types.js";
import type { Notifier } from "src/notify/notifier.js";
import { diffSnapshots } from "src/pipeline/diffSnapshots.js";
import { computeContentHash } from "src/pipeline/normalize.js";
import { projectState } from "src/pipeline/projectState.js";
import { planNotifications } from "src/pipeline/rules.js";
import { parseRawProduct } from "src/source/parseRawProduct.js";
import type { DataStore } from "src/store/dataStore.js";

export interface WatchDeps {
  /** 取得原始商品 JSON；失敗時拋出 ObservationError */
  fetchRawProduct: () => Promise<unknown>;
  store: DataStore;
  notifier: Notifier;
  now: () => Date;
  trigger: RunTrigger;
  githubRunId: string | null;
  productUrl: string;
  log?: (line: string) => void;
}

export interface WatchResult {
  run: RunRecord;
  /** 本輪新增的事件 */
  events: WatchEvent[];
  /** 本輪成功發送的冪等鍵 */
  sentKeys: string[];
}

/**
 * 執行一次觀測：抓取 → 驗證 → 封存 → 比對 → 寫入事件與狀態 → 規劃並發送通知 → 寫入執行紀錄。
 * - 狀態一律由事件推算，`state.json` 只是供人閱讀的快取
 * - 事件先於通知保存；通知失敗時冪等鍵不寫入，下一輪重送
 * - 非預期錯誤（程式 bug）寫入執行紀錄後再拋出
 */
export async function runWatch(deps: WatchDeps): Promise<WatchResult> {
  const { store } = deps;
  const log = deps.log ?? console.log;
  const startedAt = deps.now();
  const observedAt = startedAt.toISOString();
  const runId = `${deps.githubRunId ?? "local"}-${startedAt.getTime()}`;

  let events: WatchEvent[] = [];
  let snapshotHash: string | null = null;
  let failure: { kind: ObservationErrorKind | null; message: string } | null = null;
  let unexpected: unknown = null;

  try {
    const raw = await deps.fetchRawProduct();
    const product = await parseOrQuarantine(store, raw, observedAt);
    const hash = computeContentHash(raw);
    const storedEvents = await store.readEvents();
    const state = projectState(storedEvents);
    if (state.lastHash !== hash) {
      const previous = state.lastHash ? await loadObservedSnapshot(store, state.lastHash) : null;
      await store.saveSnapshot(hash, raw, observedAt);
      events = diffSnapshots(previous, { hash, product }, { observedAt });
      await store.appendEvents(events);
      await store.writeState(projectState([...storedEvents, ...events]));
    }
    await store.appendObservations([{ observedAt, hash, runId }]);
    snapshotHash = hash;
  } catch (error) {
    if (error instanceof ObservationError) {
      failure = { kind: error.kind, message: error.message };
    } else {
      unexpected = error;
      failure = { kind: null, message: String(error) };
    }
  }

  const run: RunRecord = {
    runId,
    githubRunId: deps.githubRunId,
    trigger: deps.trigger,
    startedAt: observedAt,
    durationMs: 0,
    outcome: failure ? "error" : "success",
    errorKind: failure?.kind ?? null,
    errorMessage: failure?.message ?? null,
    snapshotHash,
  };

  const sentKeys: string[] = [];
  if (!unexpected) {
    const planned = planNotifications({
      events: await store.readEvents(),
      runs: [...(await store.readRuns()), run],
      sentKeys: new Set((await store.readNotifications()).map((record) => record.key)),
      hasLegacyState: await store.hasLegacyState(),
      now: startedAt,
    });
    if (planned.length > 0) {
      try {
        await deps.notifier.send({
          text: `${planned.map((notification) => notification.text).join("\n\n")}\n\n${deps.productUrl}`,
          silent: planned.every((notification) => notification.silent),
        });
        const sentAt = deps.now().toISOString();
        await store.appendNotifications(
          planned.map((notification) => ({ key: notification.key, sentAt, runId, silent: notification.silent })),
        );
        sentKeys.push(...planned.map((notification) => notification.key));
      } catch (error) {
        if (!(error instanceof ObservationError)) throw error;
        log(`通知失敗：${error.message}`);
        // 觀測成功但通知失敗時記為 notifyFailed；觀測本身已失敗則保留觀測的錯誤分類
        if (run.outcome === "success") {
          run.outcome = "error";
          run.errorKind = error.kind;
          run.errorMessage = error.message;
        }
      }
    }
  }

  run.durationMs = deps.now().getTime() - startedAt.getTime();
  await store.appendRuns([run]);
  log(
    `[${run.runId}] ${run.trigger} ${run.outcome}${run.errorKind ? `（${run.errorKind}）` : ""}｜事件 ${events.length} 筆｜通知 ${sentKeys.length} 則`,
  );
  if (unexpected) throw unexpected;
  return { run, events, sentKeys };
}

async function parseOrQuarantine(store: DataStore, raw: unknown, observedAt: string): Promise<ProductView> {
  try {
    return parseRawProduct(raw);
  } catch (error) {
    if (error instanceof ObservationError && error.kind === "schemaMismatch") {
      await store.saveQuarantine({ observedAt, reason: error.message, raw });
    }
    throw error;
  }
}

async function loadObservedSnapshot(store: DataStore, hash: string): Promise<ObservedSnapshot> {
  const raw = await store.readSnapshot(hash);
  if (raw === null) throw new Error(`找不到上一個快照：${hash}`);
  return { hash, product: parseRawProduct(raw) };
}
