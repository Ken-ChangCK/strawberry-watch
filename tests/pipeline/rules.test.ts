import { describe, expect, it } from "vitest";
import type { RunRecord } from "src/domain/records.js";
import type { ObservedSnapshot } from "src/domain/types.js";
import { diffSnapshots } from "src/pipeline/diffSnapshots.js";
import { planNotifications } from "src/pipeline/rules.js";
import { loadProductView } from "tests/helpers/snapshots.js";

function run(index: number, outcome: "success" | "error", errorKind: RunRecord["errorKind"] = null): RunRecord {
  return {
    runId: `r${index}`,
    githubRunId: null,
    trigger: "manual",
    startedAt: new Date(Date.UTC(2026, 11, 8, 1, index * 15)).toISOString(),
    durationMs: 1000,
    outcome,
    errorKind: outcome === "error" ? (errorKind ?? "network") : null,
    errorMessage: outcome === "error" ? "HTTP 503" : null,
    snapshotHash: outcome === "success" ? "h" : null,
  };
}

const base: ObservedSnapshot = { hash: "h1", product: loadProductView() };
const baselineEvents = diffSnapshots(null, base, { observedAt: "2026-12-08T01:00:00.000Z" });

describe("planNotifications 事件通知", () => {
  it("baseline 發出開始監控；有 legacy 狀態時不發", () => {
    const input = { events: baselineEvents, runs: [run(0, "success")], sentKeys: new Set<string>() };
    const [message] = planNotifications({ ...input, hasLegacyState: false });
    expect(message.key).toBe(`event:${baselineEvents[0].id}`);
    expect(message.text).toContain("開始監控：草莓大福8入");
    expect(planNotifications({ ...input, hasLegacyState: true })).toEqual([]);
  });

  it("數量 0→3 發通知；3→0 與規格移除不發；已發送的 key 不重發", () => {
    const restocked = structuredClone(base.product);
    restocked.variants[0].quantity = 3;
    const soldOut = structuredClone(restocked);
    soldOut.variants[0].quantity = 0;
    soldOut.variants.pop();
    const up = diffSnapshots(base, { hash: "h2", product: restocked }, { observedAt: "2026-12-08T01:15:00.000Z" });
    const down = diffSnapshots({ hash: "h2", product: restocked }, { hash: "h3", product: soldOut }, { observedAt: "2026-12-08T01:30:00.000Z" });
    const events = [...baselineEvents, ...up, ...down];
    const sentKeys = new Set([`event:${baselineEvents[0].id}`]);

    const messages = planNotifications({ events, runs: [run(0, "success")], sentKeys, hasLegacyState: false });
    expect(messages.map((message) => message.key)).toEqual([`event:${up[0].id}`]);
    expect(messages[0].text).toBe("🍓 有貨！12/9 / 5 剩 3");

    sentKeys.add(`event:${up[0].id}`);
    expect(planNotifications({ events, runs: [run(0, "success")], sentKeys, hasLegacyState: false })).toEqual([]);
  });

  it("開賣時間、新取貨日、欄位變動都會通知", () => {
    const changed = structuredClone(base.product);
    changed.availableStartTime = "2026-12-14T10:00:00.000Z";
    changed.maxOrderQuantity = 1;
    changed.variants.push({ key: "new", name: "12/21 / 5", quantity: 10, priceCents: 3250 });
    const events = diffSnapshots(base, { hash: "h2", product: changed }, { observedAt: "2026-12-08T01:15:00.000Z" });
    const texts = planNotifications({ events, runs: [], sentKeys: new Set(), hasLegacyState: true }).map((message) => message.text);
    expect(texts).toEqual([
      "📅 開賣時間更新：12/7（一）18:00 → 12/14（一）18:00",
      "✏️ 每單上限變更：2 → 1",
      "🆕 新取貨日上架：12/21 / 5（剩 10）",
    ]);
  });
});

describe("planNotifications 開賣結束時間與標題（Spec v4）", () => {
  it("結束時間與標題變更發出靜音通知", () => {
    const changed = structuredClone(base.product);
    changed.availableEndTime = "2026-12-08T22:00:00.000Z";
    changed.title = "【5盒組】草莓大福8入";
    const events = diffSnapshots(base, { hash: "h2", product: changed }, { observedAt: "2026-12-08T12:00:00.000Z" });
    const messages = planNotifications({ events, runs: [], sentKeys: new Set(), hasLegacyState: true });
    expect(messages.map(({ text, silent }) => ({ text, silent }))).toEqual([
      { text: "🕕 開賣結束時間更新：未設定 → 12/9（三）06:00", silent: true },
      { text: "✏️ 標題變更：草莓大福8入 → 【5盒組】草莓大福8入", silent: true },
    ]);
  });

  it("baseline 已設定結束時間時顯示開賣時段起訖", () => {
    const product = structuredClone(base.product);
    product.availableStartTime = "2026-12-08T10:00:00.000Z";
    product.availableEndTime = "2026-12-08T22:00:00.000Z";
    const events = diffSnapshots(null, { hash: "h1", product }, { observedAt: "2026-12-08T12:00:00.000Z" });
    const [message] = planNotifications({ events, runs: [], sentKeys: new Set(), hasLegacyState: false });
    expect(message.text).toContain("開賣時段：12/8（二）18:00 – 12/9（三）06:00");
  });
});

describe("planNotifications 異常告警", () => {
  const noEvents = { events: [], sentKeys: new Set<string>(), hasLegacyState: true };

  it("連續 2 次失敗不告警；第 3 次告警一次，key 以第一次失敗的 run 命名", () => {
    expect(planNotifications({ ...noEvents, runs: [run(0, "success"), run(1, "error"), run(2, "error")] })).toEqual([]);
    const runs = [run(0, "success"), run(1, "error"), run(2, "error"), run(3, "error", "blocked")];
    const [alert] = planNotifications({ ...noEvents, runs });
    expect(alert.key).toBe("errorAlert:r1");
    expect(alert.text).toContain("監控連續失敗 3 次");
    expect(alert.silent).toBe(false);
    expect(planNotifications({ ...noEvents, runs, sentKeys: new Set(["errorAlert:r1"]) })).toEqual([]);
  });

  it("告警後恢復時通知一次；沒告警過的失敗恢復不通知", () => {
    const runs = [run(1, "error"), run(2, "error"), run(3, "error"), run(4, "success")];
    const [recovered] = planNotifications({ ...noEvents, runs, sentKeys: new Set(["errorAlert:r1"]) });
    expect(recovered.key).toBe("recovered:r1");
    expect(recovered.text).toContain("監控恢復正常");
    expect(planNotifications({ ...noEvents, runs })).toEqual([]);
    expect(planNotifications({ ...noEvents, runs, sentKeys: new Set(["errorAlert:r1", "recovered:r1"]) })).toEqual([]);
  });

  it("notifyFailed 不算觀測失敗", () => {
    const runs = [run(1, "error", "notifyFailed"), run(2, "error", "notifyFailed"), run(3, "error", "notifyFailed")];
    expect(planNotifications({ ...noEvents, runs })).toEqual([]);
  });
});
