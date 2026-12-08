import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { RunRecord } from "src/domain/records.js";
import { EMPTY_STATE } from "src/pipeline/projectState.js";
import { diffSnapshots } from "src/pipeline/diffSnapshots.js";
import { computeContentHash } from "src/pipeline/normalize.js";
import { createDataStore } from "src/store/dataStore.js";
import { loadProductView, loadRawSnapshot } from "tests/helpers/snapshots.js";

function createTempStore() {
  const rootDir = mkdtempSync(path.join(tmpdir(), "sw-store-"));
  return { rootDir, store: createDataStore(rootDir) };
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

function run(overrides: Partial<RunRecord>): RunRecord {
  return {
    runId: "r1",
    githubRunId: null,
    trigger: "manual",
    startedAt: "2026-12-08T01:00:00.000Z",
    durationMs: 1000,
    outcome: "success",
    errorKind: null,
    errorMessage: null,
    snapshotHash: null,
    ...overrides,
  };
}

describe("dataStore 快照", () => {
  it("以 gzip 封存在觀測月份目錄，讀回與原始 JSON 相同", async () => {
    const { rootDir, store } = createTempStore();
    const raw = loadRawSnapshot();
    const hash = computeContentHash(raw);
    expect(await store.saveSnapshot(hash, raw, "2026-12-08T01:00:00.000Z")).toBe(true);
    expect(listFiles(rootDir)).toEqual([`snapshots/2026/12/${hash}.json.gz`]);
    expect(await store.readSnapshot(hash)).toEqual(raw);
  });

  it("同月份同一個 hash 只寫一次；跨月份重複出現時寫在新月份，讀取仍找得到", async () => {
    const { rootDir, store } = createTempStore();
    const raw = loadRawSnapshot();
    const hash = computeContentHash(raw);
    await store.saveSnapshot(hash, raw, "2026-12-08T01:00:00.000Z");
    expect(await store.saveSnapshot(hash, raw, "2026-12-20T01:00:00.000Z")).toBe(false);
    expect(await store.saveSnapshot(hash, raw, "2027-01-02T01:00:00.000Z")).toBe(true);
    expect(listFiles(path.join(rootDir, "snapshots"))).toEqual([`2026/12/${hash}.json.gz`, `2027/01/${hash}.json.gz`]);
    expect(await store.readSnapshot(hash)).toEqual(raw);
  });

  it("找不到快照時回傳 null", async () => {
    const { store } = createTempStore();
    expect(await store.readSnapshot("a".repeat(64))).toBeNull();
  });

  it("拒絕不是 SHA-256 hex 的 hash，避免寫出 data 目錄", async () => {
    const { rootDir, store } = createTempStore();
    await expect(store.saveSnapshot("../../escape", {}, "2026-12-08T01:00:00.000Z")).rejects.toThrow("hash");
    await expect(store.readSnapshot("../x")).rejects.toThrow("hash");
    expect(listFiles(rootDir)).toEqual([]);
  });
});

describe("dataStore JSONL 紀錄", () => {
  it("依紀錄時間（UTC）分月寫入，跨月依序讀回", async () => {
    const { rootDir, store } = createTempStore();
    // 台灣時間 2027-01-01 07:00 仍是 UTC 2026-12-31，歸在 12 月
    await store.appendRuns([run({ runId: "a", startedAt: "2026-12-31T23:00:00.000Z" })]);
    await store.appendRuns([run({ runId: "b", startedAt: "2027-01-01T00:30:00.000Z" })]);
    await store.appendObservations([{ observedAt: "2026-12-31T23:00:00.000Z", hash: "h", runId: "a" }]);
    await store.appendNotifications([{ key: "event:x", sentAt: "2027-01-01T00:30:00.000Z", runId: "b", silent: false }]);
    await store.appendCronProbes([{ schedule: "7,37 * * * *", startedAt: "2026-12-08T01:09:00.000Z", githubRunId: "1" }]);

    expect(listFiles(rootDir)).toEqual([
      "cron-probe/2026-12.jsonl",
      "notifications/2027-01.jsonl",
      "observations/2026-12.jsonl",
      "runs/2026-12.jsonl",
      "runs/2027-01.jsonl",
    ]);
    expect((await store.readRuns()).map((record) => record.runId)).toEqual(["a", "b"]);
    expect(await store.readObservations()).toHaveLength(1);
    expect(await store.readNotifications()).toHaveLength(1);
    expect(await store.readCronProbes()).toHaveLength(1);
  });

  it("事件只追加：再寫一批時既有內容不變", async () => {
    const { store } = createTempStore();
    const product = loadProductView();
    const baseline = diffSnapshots(null, { hash: "h1", product }, { observedAt: "2026-12-08T01:00:00.000Z" });
    const changed = structuredClone(product);
    changed.variants[0].quantity = 3;
    const next = diffSnapshots({ hash: "h1", product }, { hash: "h2", product: changed }, { observedAt: "2026-12-08T01:15:00.000Z" });

    await store.appendEvents(baseline);
    const afterFirst = await store.readEvents();
    await store.appendEvents(next);
    const afterSecond = await store.readEvents();
    expect(afterSecond.slice(0, afterFirst.length)).toEqual(afterFirst);
    expect(afterSecond).toEqual([...baseline, ...next]);
  });

  it("沒有任何紀錄時讀回空陣列", async () => {
    const { store } = createTempStore();
    expect(await store.readEvents()).toEqual([]);
    expect(await store.readRuns()).toEqual([]);
  });
});

describe("dataStore 狀態、洞察、隔離區與 legacy", () => {
  it("state 寫入後讀回相同；尚未寫入時為 null", async () => {
    const { store } = createTempStore();
    expect(await store.readState()).toBeNull();
    const state = { ...EMPTY_STATE, lastHash: "h1", variants: { k: { name: "12/9 / 5", quantity: 0 } } };
    await store.writeState(state);
    expect(await store.readState()).toEqual(state);
  });

  it("insights 寫成可讀的 JSON 檔", async () => {
    const { rootDir, store } = createTempStore();
    await store.writeInsights({ drops: [] });
    expect(listFiles(rootDir)).toEqual(["insights.json"]);
  });

  it("隔離區以觀測時間命名並保存原因與原始 JSON", async () => {
    const { rootDir, store } = createTempStore();
    await store.saveQuarantine({ observedAt: "2026-12-08T01:02:03.456Z", reason: "variations: Required", raw: { a: 1 } });
    const files = listFiles(rootDir);
    expect(files).toEqual(["quarantine/2026/12/2026-12-08T01-02-03-456Z.json.gz"]);
    expect(await store.readQuarantine(files[0])).toEqual({
      observedAt: "2026-12-08T01:02:03.456Z",
      reason: "variations: Required",
      raw: { a: 1 },
    });
  });

  it("readQuarantine 拒絕隔離區以外的路徑；不合法的時間拋錯", async () => {
    const { store } = createTempStore();
    await expect(store.readQuarantine("../outside.json.gz")).rejects.toThrow("隔離區");
    await expect(store.readQuarantine("state.json")).rejects.toThrow("隔離區");
    await expect(store.appendRuns([run({ startedAt: "not-a-date" })])).rejects.toThrow("不合法的時間");
  });

  it("有 legacy/state.json 時 hasLegacyState 為 true", async () => {
    const { rootDir, store } = createTempStore();
    expect(await store.hasLegacyState()).toBe(false);
    mkdirSync(path.join(rootDir, "legacy"));
    writeFileSync(path.join(rootDir, "legacy", "state.json"), "{}");
    expect(await store.hasLegacyState()).toBe(true);
  });
});
