import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ObservationError } from "src/domain/errors.js";
import type { OutgoingMessage } from "src/notify/notifier.js";
import { runWatch, type WatchDeps } from "src/pipeline/runWatch.js";
import { createDataStore } from "src/store/dataStore.js";
import { loadRawSnapshot } from "tests/helpers/snapshots.js";

export const PRODUCT_URL = "https://example.test/products/strawberry-dafu";

/** 每次觀測的來源結果：原始 JSON 或要拋出的錯誤 */
export type SourceStep = Record<string, unknown> | ObservationError;

/**
 * runWatch 的測試環境：暫存 data 目錄、可排程的假來源、可故障的假通知器、每次呼叫前進 15 分鐘的假時鐘。
 */
export function createWatchHarness(options: { legacy?: boolean } = {}) {
  const rootDir = mkdtempSync(path.join(tmpdir(), "sw-watch-"));
  if (options.legacy) {
    mkdirSync(path.join(rootDir, "legacy"));
    writeFileSync(path.join(rootDir, "legacy", "state.json"), "{}");
  }
  const store = createDataStore(rootDir);
  const sent: OutgoingMessage[] = [];
  const logs: string[] = [];
  let notifierFails = false;
  let clock = new Date("2026-12-08T01:00:00.000Z").getTime();

  async function observe(step: SourceStep, overrides: Partial<WatchDeps> = {}) {
    const startedAt = clock;
    clock += 15 * 60 * 1000;
    let tick = startedAt;
    return runWatch({
      fetchRawProduct: async () => {
        if (step instanceof ObservationError) throw step;
        return step;
      },
      store,
      notifier: {
        async send(message) {
          if (notifierFails) throw new ObservationError("notifyFailed", "Telegram 發送失敗：HTTP 500");
          sent.push(message);
        },
      },
      // 每次讀取時間前進 1 秒，讓 durationMs 有值
      now: () => new Date((tick += 1000) - 1000),
      trigger: "manual",
      githubRunId: "777",
      productUrl: PRODUCT_URL,
      log: (line) => logs.push(line),
      ...overrides,
    });
  }

  return {
    rootDir,
    store,
    sent,
    logs,
    observe,
    setNotifierFails(fails: boolean) {
      notifierFails = fails;
    },
  };
}

/** 真實快照，並把第 index 個取貨日的數量改成 quantity */
export function snapshotWithQuantity(index: number, quantity: number): Record<string, unknown> {
  const raw = loadRawSnapshot();
  (raw.variations as Array<Record<string, unknown>>)[index].quantity = quantity;
  return raw;
}
