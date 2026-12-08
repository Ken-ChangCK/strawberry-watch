import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ObservationError } from "src/domain/errors.js";
import { createWatchHarness, PRODUCT_URL, snapshotWithQuantity } from "tests/helpers/watchHarness.js";
import { loadRawSnapshot } from "tests/helpers/snapshots.js";

function countFiles(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;
}

describe("runWatch", () => {
  it("首次執行：封存快照、baseline 事件、觀測與執行紀錄，並發出開始監控", async () => {
    const harness = createWatchHarness();
    const result = await harness.observe(loadRawSnapshot());

    expect(result.run).toMatchObject({ outcome: "success", trigger: "manual", githubRunId: "777", errorKind: null });
    expect(result.run.durationMs).toBeGreaterThan(0);
    expect(countFiles(path.join(harness.rootDir, "snapshots"))).toBe(1);
    expect((await harness.store.readEvents()).map((event) => event.type)).toEqual(["snapshotBaseline"]);
    expect(await harness.store.readObservations()).toHaveLength(1);
    expect(await harness.store.readRuns()).toEqual([result.run]);
    expect((await harness.store.readState())?.lastHash).toBe(result.run.snapshotHash);
    expect(harness.sent).toHaveLength(1);
    expect(harness.sent[0].text).toContain("開始監控");
    expect(harness.sent[0].text).toContain(PRODUCT_URL);
    expect(await harness.store.readNotifications()).toHaveLength(1);
  });

  it("有 legacy 狀態時首次執行不發開始監控", async () => {
    const harness = createWatchHarness({ legacy: true });
    await harness.observe(loadRawSnapshot());
    expect(await harness.store.readEvents()).toHaveLength(1);
    expect(harness.sent).toEqual([]);
  });

  it("內容不變：不新增快照與事件，只追加觀測與執行紀錄", async () => {
    const harness = createWatchHarness();
    await harness.observe(loadRawSnapshot());
    await harness.observe(loadRawSnapshot());
    expect(countFiles(path.join(harness.rootDir, "snapshots"))).toBe(1);
    expect(await harness.store.readEvents()).toHaveLength(1);
    expect(await harness.store.readObservations()).toHaveLength(2);
    expect(await harness.store.readRuns()).toHaveLength(2);
    expect(harness.sent).toHaveLength(1);
  });

  it("數量 0→3：新增快照與事件、發出有貨通知並記錄冪等鍵", async () => {
    const harness = createWatchHarness();
    await harness.observe(loadRawSnapshot());
    const result = await harness.observe(snapshotWithQuantity(0, 3));

    expect(result.events.map((event) => event.type)).toEqual(["variantQuantityChanged"]);
    expect(countFiles(path.join(harness.rootDir, "snapshots"))).toBe(2);
    expect(harness.sent[1].text).toContain("🍓 有貨！12/9 / 5 剩 3");
    expect((await harness.store.readNotifications()).map((record) => record.key)).toContain(`event:${result.events[0].id}`);
    expect((await harness.store.readState())?.variants["6b12308c51e8f6000f7d2867"].quantity).toBe(3);
  });

  it("通知失敗：事件照常保存，下一輪重送同一則通知且事件不重複（AC11）", async () => {
    const harness = createWatchHarness();
    await harness.observe(loadRawSnapshot());
    harness.setNotifierFails(true);
    const failed = await harness.observe(snapshotWithQuantity(0, 3));
    expect(failed.run).toMatchObject({ outcome: "error", errorKind: "notifyFailed", snapshotHash: expect.any(String) });
    expect(await harness.store.readEvents()).toHaveLength(2);
    expect(await harness.store.readNotifications()).toHaveLength(1);

    harness.setNotifierFails(false);
    const retried = await harness.observe(snapshotWithQuantity(0, 3));
    expect(retried.run.outcome).toBe("success");
    expect(await harness.store.readEvents()).toHaveLength(2);
    expect(harness.sent.at(-1)?.text).toContain("🍓 有貨！12/9 / 5 剩 3");
    expect(await harness.store.readNotifications()).toHaveLength(2);
  });

  it.each([
    ["blocked", new ObservationError("blocked", "找不到商品資料")],
    ["network", new ObservationError("network", "HTTP 503")],
  ] as const)("來源錯誤 %s：只寫執行紀錄，不產生事件", async (kind, error) => {
    const harness = createWatchHarness();
    const result = await harness.observe(error);
    expect(result.run).toMatchObject({ outcome: "error", errorKind: kind, errorMessage: error.message, snapshotHash: null });
    expect(await harness.store.readEvents()).toEqual([]);
    expect(await harness.store.readObservations()).toEqual([]);
  });

  it("格式不符：記為 schemaMismatch，不產生事件，原始 JSON 存入隔離區（AC9）", async () => {
    const harness = createWatchHarness();
    const raw = loadRawSnapshot();
    delete raw.variations;
    const result = await harness.observe(raw);
    expect(result.run).toMatchObject({ outcome: "error", errorKind: "schemaMismatch" });
    expect(await harness.store.readEvents()).toEqual([]);
    expect(countFiles(path.join(harness.rootDir, "quarantine"))).toBe(1);
    expect(countFiles(path.join(harness.rootDir, "snapshots"))).toBe(0);
  });

  it("連續 3 次失敗只告警一次，恢復時通知一次（AC10）", async () => {
    const harness = createWatchHarness({ legacy: true });
    await harness.observe(loadRawSnapshot());
    for (let index = 0; index < 4; index++) await harness.observe(new ObservationError("network", "HTTP 503"));
    expect(harness.sent.map((message) => message.text)).toEqual([expect.stringContaining("監控連續失敗 3 次")]);
    await harness.observe(loadRawSnapshot());
    await harness.observe(loadRawSnapshot());
    expect(harness.sent).toHaveLength(2);
    expect(harness.sent[1].text).toContain("監控恢復正常");
  });

  it("非預期錯誤（例如程式 bug）仍寫入執行紀錄後再拋出", async () => {
    const harness = createWatchHarness();
    await expect(
      harness.observe(loadRawSnapshot(), {
        fetchRawProduct: async () => {
          throw new TypeError("boom");
        },
      }),
    ).rejects.toThrow("boom");
    expect(await harness.store.readRuns()).toMatchObject([{ outcome: "error", errorKind: null, errorMessage: "TypeError: boom" }]);
  });

  it("log 不含 token 或 chat id（AC16）", async () => {
    const harness = createWatchHarness();
    await harness.observe(loadRawSnapshot());
    await harness.observe(new ObservationError("network", "HTTP 503"));
    const output = harness.logs.join("\n");
    expect(output).not.toMatch(/\d{6,}:[A-Za-z0-9_-]{20,}/);
    expect(output).toContain("success");
  });
});
