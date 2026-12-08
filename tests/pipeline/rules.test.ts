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

/** 晚於 fixture 開賣時間（12/7 18:00），不會觸發提醒 */
const NOW = new Date("2026-12-08T02:00:00.000Z");

const base: ObservedSnapshot = { hash: "h1", product: loadProductView() };
const baselineEvents = diffSnapshots(null, base, { observedAt: "2026-12-08T01:00:00.000Z" });

describe("planNotifications 事件通知", () => {
  it("baseline 發出開始監控；有 legacy 狀態時不發", () => {
    const input = { events: baselineEvents, runs: [run(0, "success")], sentKeys: new Set<string>(), now: NOW };
    const [message] = planNotifications({ ...input, hasLegacyState: false, now: NOW });
    expect(message.key).toBe(`event:${baselineEvents[0].id}`);
    expect(message.text).toContain("開始監控：草莓大福8入");
    expect(planNotifications({ ...input, hasLegacyState: true, now: NOW })).toEqual([]);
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

    const messages = planNotifications({ events, runs: [run(0, "success")], sentKeys, hasLegacyState: false, now: NOW });
    expect(messages.map((message) => message.key)).toEqual([`event:${up[0].id}`]);
    expect(messages[0].text).toBe("🍓 有貨！12/9 / 5 剩 3");

    sentKeys.add(`event:${up[0].id}`);
    expect(planNotifications({ events, runs: [run(0, "success")], sentKeys, hasLegacyState: false, now: NOW })).toEqual([]);
  });

  it("開賣時間、新取貨日、欄位變動都會通知；開賣時間與欄位變動為靜音（AC4）", () => {
    const changed = structuredClone(base.product);
    changed.availableStartTime = "2026-12-14T10:00:00.000Z";
    changed.maxOrderQuantity = 1;
    changed.variants.push({ key: "new", name: "12/21 / 5", quantity: 10, priceCents: 3250 });
    const events = diffSnapshots(base, { hash: "h2", product: changed }, { observedAt: "2026-12-08T01:15:00.000Z" });
    const messages = planNotifications({ events, runs: [], sentKeys: new Set(), hasLegacyState: true, now: NOW });
    expect(messages.map(({ text, silent }) => ({ text, silent }))).toEqual([
      { text: "📅 開賣時間更新：12/7（一）18:00 → 12/14（一）18:00", silent: true },
      { text: "✏️ 每單上限變更：2 → 1", silent: true },
      { text: "🆕 新取貨日上架：12/21 / 5（剩 10）", silent: false },
    ]);
  });
});

describe("planNotifications 開賣結束時間與標題（Spec v4）", () => {
  it("結束時間與標題變更發出靜音通知", () => {
    const changed = structuredClone(base.product);
    changed.availableEndTime = "2026-12-08T22:00:00.000Z";
    changed.title = "【5盒組】草莓大福8入";
    const events = diffSnapshots(base, { hash: "h2", product: changed }, { observedAt: "2026-12-08T12:00:00.000Z" });
    const messages = planNotifications({ events, runs: [], sentKeys: new Set(), hasLegacyState: true, now: NOW });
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
    const [message] = planNotifications({ events, runs: [], sentKeys: new Set(), hasLegacyState: false, now: NOW });
    expect(message.text).toContain("開賣時段：12/8（二）18:00 – 12/9（三）06:00");
  });
});

describe("planNotifications 異常告警", () => {
  const noEvents = { events: [], sentKeys: new Set<string>(), hasLegacyState: true, now: NOW };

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

/** 下一批開賣時間 T：12/9（三）18:00 */
const SALE_START = "2026-12-09T10:00:00.000Z";
const SALE_END = "2026-12-09T22:00:00.000Z";
const minutesFromStart = (minutes: number) => new Date(Date.parse(SALE_START) + minutes * 60_000);

function scheduledEvents(endTime: string | null = null) {
  const product = structuredClone(base.product);
  product.availableStartTime = SALE_START;
  product.availableEndTime = endTime;
  product.variants[0].quantity = 0;
  return { product, events: diffSnapshots(null, { hash: "s1", product }, { observedAt: "2026-12-09T08:00:00.000Z" }) };
}

function reminders(events: ReturnType<typeof scheduledEvents>["events"], now: Date, sentKeys = new Set<string>()) {
  return planNotifications({ events, runs: [], sentKeys, hasLegacyState: true, now }).filter((message) =>
    message.key.startsWith("reminder:"),
  );
}

describe("planNotifications 開賣前提醒（AC1）", () => {
  const { events } = scheduledEvents();

  it("T−70 沒有提醒；T−59 發 60 分鐘提醒；已發過不重發", () => {
    expect(reminders(events, minutesFromStart(-70))).toEqual([]);
    const [reminder] = reminders(events, minutesFromStart(-59));
    expect(reminder.key).toBe(`reminder:${SALE_START}:60`);
    expect(reminder.silent).toBe(false);
    expect(reminders(events, minutesFromStart(-50), new Set([reminder.key]))).toEqual([]);
  });

  it("T−14 發 15 分鐘提醒；沒發過 60 分鐘提醒也只補最近的一則", () => {
    const sent = new Set([`reminder:${SALE_START}:60`]);
    expect(reminders(events, minutesFromStart(-14), sent).map((message) => message.key)).toEqual([
      `reminder:${SALE_START}:15`,
    ]);
    expect(reminders(events, minutesFromStart(-14)).map((message) => message.key)).toEqual([`reminder:${SALE_START}:15`]);
  });

  it("首次得知時已過 T：不補發", () => {
    expect(reminders(events, minutesFromStart(0))).toEqual([]);
    expect(reminders(events, minutesFromStart(5))).toEqual([]);
  });

  it("提醒含 T、倒數、本批取貨日與數量", () => {
    const [reminder] = reminders(events, minutesFromStart(-59));
    expect(reminder.text).toContain("⏰ 開賣倒數 59 分鐘");
    expect(reminder.text).toContain("開賣時間：12/9（三）18:00");
    expect(reminder.text).toContain("本批取貨日：12 個，有貨 0 個");
    expect(reminder.text).toContain("- 12/9 / 5：0");
  });

  it("開賣結束時間已設定時顯示開賣時段起訖（AC4a）", () => {
    const [reminder] = reminders(scheduledEvents(SALE_END).events, minutesFromStart(-14));
    expect(reminder.text).toContain("開賣時段：12/9（三）18:00 – 12/10（四）06:00");
  });

  it("開賣時間改期後，新時間的提醒獨立計算", () => {
    const { product, events: initial } = scheduledEvents();
    const moved = structuredClone(product);
    moved.availableStartTime = "2026-12-09T11:00:00.000Z";
    const changed = diffSnapshots({ hash: "s1", product }, { hash: "s2", product: moved }, { observedAt: "2026-12-09T09:50:00.000Z" });
    const sent = new Set([`reminder:${SALE_START}:60`, `reminder:${SALE_START}:15`]);
    expect(reminders([...initial, ...changed], minutesFromStart(10), sent).map((message) => message.key)).toEqual([
      "reminder:2026-12-09T11:00:00.000Z:60",
    ]);
  });
});

describe("planNotifications 有貨判斷（AC3）", () => {
  function restockAt(observedAt: string) {
    const { product, events } = scheduledEvents();
    const restocked = structuredClone(product);
    restocked.variants[0].quantity = 5;
    const changed = diffSnapshots({ hash: "s1", product }, { hash: "s2", product: restocked }, { observedAt });
    return { all: [...events, ...changed], restock: changed[0] };
  }

  it("T 之前 0→5：事件存在但不發有貨通知（開賣後也不補發）", () => {
    const { all, restock } = restockAt(minutesFromStart(-10).toISOString());
    expect(restock.type).toBe("variantQuantityChanged");
    const keys = planNotifications({ events: all, runs: [], sentKeys: new Set(), hasLegacyState: true, now: minutesFromStart(20) }).map(
      (message) => message.key,
    );
    expect(keys).not.toContain(`event:${restock.id}`);
  });

  it("T 之後 0→5：發出響鈴的有貨通知", () => {
    const { all, restock } = restockAt(minutesFromStart(1).toISOString());
    const messages = planNotifications({ events: all, runs: [], sentKeys: new Set(), hasLegacyState: true, now: minutesFromStart(1) });
    expect(messages.find((message) => message.key === `event:${restock.id}`)).toEqual({
      key: `event:${restock.id}`,
      text: "🍓 有貨！12/9 / 5 剩 5",
      silent: false,
    });
  });
});

describe("planNotifications 壅塞通知（AC12a）", () => {
  const { events } = scheduledEvents();
  function saleRun(id: string, minutes: number, outcome: "success" | "error"): RunRecord {
    return {
      runId: id,
      githubRunId: null,
      trigger: "salePoll",
      startedAt: minutesFromStart(minutes).toISOString(),
      durationMs: 1000,
      outcome,
      errorKind: outcome === "error" ? "blocked" : null,
      errorMessage: outcome === "error" ? "site busy" : null,
      snapshotHash: outcome === "success" ? "s1" : null,
    };
  }
  const plan = (runs: RunRecord[], sentKeys: Set<string>, minutes: number) =>
    planNotifications({ events, runs, sentKeys, hasLegacyState: true, now: minutesFromStart(minutes) }).filter((message) =>
      message.key.startsWith("congestion"),
    );
  const sentBase = new Set([`reminder:${SALE_START}:60`, `reminder:${SALE_START}:15`]);

  it("sale window 內第一次 blocked：響鈴的壅塞通知", () => {
    const [message] = plan([saleRun("a", -1, "success"), saleRun("b", 0, "error")], sentBase, 0);
    expect(message).toEqual({ key: `congestion:${SALE_START}`, text: "🚧 網站壅塞中，請手動刷新", silent: false });
  });

  it("同一個 window 再次 blocked：不重發", () => {
    const sent = new Set([...sentBase, `congestion:${SALE_START}`]);
    expect(plan([saleRun("b", 0, "error"), saleRun("c", 1, "success"), saleRun("d", 2, "error")], sent, 2)).toEqual([]);
  });

  it("恢復時發一則靜音通知；之後不重發", () => {
    const runs = [saleRun("b", 0, "error"), saleRun("c", 1, "success")];
    const sent = new Set([...sentBase, `congestion:${SALE_START}`]);
    expect(plan(runs, sent, 1)).toEqual([
      { key: `congestionRecovered:${SALE_START}`, text: "✅ 網站恢復回應", silent: true },
    ]);
    sent.add(`congestionRecovered:${SALE_START}`);
    expect(plan(runs, sent, 1)).toEqual([]);
  });

  it("sale window 外的 blocked 不發壅塞通知", () => {
    expect(plan([saleRun("x", -45, "error")], new Set(), -45)).toEqual([]);
    expect(plan([saleRun("y", 31, "error")], sentBase, 31)).toEqual([]);
  });
});
