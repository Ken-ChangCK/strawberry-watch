import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ObservationError } from "src/domain/errors.js";
import type { RunRecord } from "src/domain/records.js";
import { runWatchSession } from "src/pipeline/watchSession.js";
import { createDataStore } from "src/store/dataStore.js";
import { loadRawSnapshot } from "tests/helpers/snapshots.js";

/** 下一批開賣時間 T */
const SALE_START = "2026-12-09T10:00:00.000Z";
const MINUTE = 60_000;
const atMinutes = (minutes: number) => Date.parse(SALE_START) + minutes * MINUTE;

function snapshotStartingAt(startTime: string): Record<string, unknown> {
  const raw = loadRawSnapshot();
  raw.available_start_time = startTime;
  return raw;
}

type Step = Record<string, unknown> | ObservationError;

/**
 * 假時鐘：只有 sleep 會推進時間；每次觀測由 `nextStep(index)` 決定來源結果。
 */
function createSession(options: { startMinutes: number; nextStep: (index: number) => Step; persistFails?: boolean }) {
  const store = createDataStore(mkdtempSync(path.join(tmpdir(), "sw-session-")));
  let clock = atMinutes(options.startMinutes);
  let fetchCount = 0;
  const persistedAt: number[] = [];
  const sleeps: number[] = [];
  const logs: string[] = [];

  const run = () =>
    runWatchSession({
      fetchRawProduct: async () => {
        const step = options.nextStep(fetchCount++);
        if (step instanceof ObservationError) throw step;
        return step;
      },
      store,
      notifier: { async send() {} },
      now: () => new Date(clock),
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      persist: async () => {
        persistedAt.push(clock);
        if (options.persistFails) throw new Error("push rejected");
      },
      trigger: "external",
      githubRunId: "900",
      productUrl: "https://example.test/products/strawberry-dafu",
      log: (line) => logs.push(line),
    });
  return { run, store, persistedAt, sleeps, logs };
}

const intervalsSeconds = (runs: RunRecord[]) =>
  runs.slice(1).map((run, index) => (Date.parse(run.startedAt) - Date.parse(runs[index].startedAt)) / 1000);

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

describe("runWatchSession 開賣時段加速（AC2）", () => {
  it("T−30 到 T+30 連續 salePoll，中位間隔 ≤ 30 秒；約每 5 分鐘 persist 一次，結束再 persist", async () => {
    const session = createSession({ startMinutes: -30, nextStep: () => snapshotStartingAt(SALE_START) });
    await session.run();
    const runs = await session.store.readRuns();

    expect(runs[0].trigger).toBe("external");
    expect(runs.slice(1).every((run) => run.trigger === "salePoll")).toBe(true);
    expect(runs.every((run) => run.githubRunId === "900")).toBe(true);
    expect(Date.parse(runs[0].startedAt)).toBe(atMinutes(-30));
    expect(Date.parse(runs[runs.length - 1].startedAt)).toBeGreaterThanOrEqual(atMinutes(29));
    expect(Date.parse(runs[runs.length - 1].startedAt)).toBeLessThanOrEqual(atMinutes(30));
    expect(median(intervalsSeconds(runs))).toBeLessThanOrEqual(30);

    // 60 分鐘內每 5 分鐘一次（12 次）加上結束時一次
    expect(session.persistedAt).toHaveLength(13);
    const gaps = session.persistedAt.slice(1, -1).map((at, index) => at - session.persistedAt[index]);
    expect(gaps.every((gap) => gap >= 5 * MINUTE && gap < 6 * MINUTE)).toBe(true);
  });

  it("不在 window 內：只觀測一次，結束時 persist 一次", async () => {
    const session = createSession({ startMinutes: -45, nextStep: () => snapshotStartingAt(SALE_START) });
    await session.run();
    expect(await session.store.readRuns()).toHaveLength(1);
    expect(session.sleeps).toEqual([]);
    expect(session.persistedAt).toHaveLength(1);
  });

  it("迴圈中改期到 window 之外：結束迴圈", async () => {
    const moved = "2026-12-09T13:00:00.000Z";
    const session = createSession({
      startMinutes: -10,
      nextStep: (index) => snapshotStartingAt(index < 3 ? SALE_START : moved),
    });
    await session.run();
    const runs = await session.store.readRuns();
    expect(runs).toHaveLength(4);
    expect(session.persistedAt).toHaveLength(1);
  });

  it("開賣時段連續被擋：間隔 20、40、60、60 秒，成功後回到 20 秒（AC12b）", async () => {
    const blocked = new ObservationError("blocked", "site busy");
    const session = createSession({
      startMinutes: 25,
      nextStep: (index) => (index >= 1 && index <= 4 ? blocked : snapshotStartingAt(SALE_START)),
    });
    await session.run();
    const runs = await session.store.readRuns();
    expect(runs.slice(0, 7).map((run) => run.errorKind)).toEqual([null, "blocked", "blocked", "blocked", "blocked", null, null]);
    expect(intervalsSeconds(runs).slice(0, 6)).toEqual([20, 40, 60, 60, 60, 20]);
  });
});

describe("runWatchSession 保存失敗", () => {
  it("迴圈中保存失敗只記錄、不中斷觀測；結束時的保存失敗會拋出", async () => {
    const session = createSession({ startMinutes: 20, nextStep: () => snapshotStartingAt(SALE_START), persistFails: true });
    await expect(session.run()).rejects.toThrow("push rejected");
    expect(Date.parse((await session.store.readRuns()).at(-1)!.startedAt)).toBeGreaterThanOrEqual(atMinutes(29));
    expect(session.logs.filter((line) => line.startsWith("保存資料失敗"))).toHaveLength(2);
  });
});

describe("runWatchSession 平常時段重試（AC12b）", () => {
  it("network 錯誤 10 秒後重試 1 次", async () => {
    const network = new ObservationError("network", "HTTP 503");
    const session = createSession({ startMinutes: -120, nextStep: () => network });
    await session.run();
    const runs = await session.store.readRuns();
    expect(runs.map((run) => run.errorKind)).toEqual(["network", "network"]);
    expect(intervalsSeconds(runs)).toEqual([10]);
  });

  it("重試成功就結束", async () => {
    const session = createSession({
      startMinutes: -120,
      nextStep: (index) => (index === 0 ? new ObservationError("network", "逾時") : snapshotStartingAt(SALE_START)),
    });
    await session.run();
    expect((await session.store.readRuns()).map((run) => run.outcome)).toEqual(["error", "success"]);
  });

  it("blocked 不重試", async () => {
    const session = createSession({ startMinutes: -120, nextStep: () => new ObservationError("blocked", "site busy") });
    await session.run();
    expect(await session.store.readRuns()).toHaveLength(1);
    expect(session.sleeps).toEqual([]);
  });
});
