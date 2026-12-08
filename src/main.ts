import { diffSnapshot } from "src/diffSnapshot.js";
import { fetchPageHtml } from "src/fetchPage.js";
import { formatEvent, shouldNotify } from "src/formatMessage.js";
import { sendNotification } from "src/notify.js";
import { parseProduct } from "src/parseProduct.js";
import { appendHistory, loadState, saveState, toHistoryRow, toRawHistoryRow } from "src/store.js";

/** 監控的商品頁 */
const PRODUCT_URL = "https://www.wagashi.com.tw/products/strawberry-dafu";

/** 連續失敗幾次才告警 */
const ERROR_ALERT_THRESHOLD = 3;

async function run(): Promise<void> {
  const state = await loadState();
  const now = new Date().toISOString();

  let html: string;
  let snapshot;
  try {
    html = await fetchPageHtml(PRODUCT_URL);
    snapshot = parseProduct(html);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    state.consecutiveErrors++;
    console.error(`[${state.consecutiveErrors}] 抓取失敗：${reason}`);
    if (state.consecutiveErrors >= ERROR_ALERT_THRESHOLD && !state.errorAlerted) {
      await sendNotification(`⚠️ 監控連續失敗 ${state.consecutiveErrors} 次\n${reason}\n${PRODUCT_URL}`);
      await appendHistory([toRawHistoryRow(now, "errorAlert", reason)]);
      state.errorAlerted = true;
    }
    await saveState(state);
    return;
  }

  const messages: string[] = [];
  const historyRows: string[] = [];
  if (state.errorAlerted) {
    messages.push(`✅ 監控恢復正常（先前連續失敗 ${state.consecutiveErrors} 次）`);
    historyRows.push(toRawHistoryRow(now, "recovered", `errors=${state.consecutiveErrors}`));
  }

  const events = diffSnapshot(state.snapshot, snapshot);
  for (const event of events) {
    historyRows.push(toHistoryRow(now, event));
    if (shouldNotify(event)) messages.push(formatEvent(event));
  }

  const inStock = snapshot.variants.filter((variant) => variant.quantity > 0).length;
  console.log(`開賣：${snapshot.availableStartTime ?? "未設定"}｜取貨日 ${snapshot.variants.length} 個，有貨 ${inStock} 個｜事件 ${events.length} 筆`);

  // 先通知再存狀態：通知失敗時不更新狀態，下次執行會重新偵測並重送
  if (messages.length > 0) {
    await sendNotification(`${messages.join("\n\n")}\n\n${PRODUCT_URL}`);
  }
  await appendHistory(historyRows);
  await saveState({ snapshot, consecutiveErrors: 0, errorAlerted: false });
}

run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
