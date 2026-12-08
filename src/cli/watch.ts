import path from "node:path";
import { resolveTrigger } from "src/cli/resolveTrigger.js";
import { createConsoleNotifier, createTelegramNotifier } from "src/notify/telegram.js";
import { runWatch } from "src/pipeline/runWatch.js";
import { fetchRawProduct } from "src/source/shoplineSource.js";
import { createDataStore } from "src/store/dataStore.js";

/** 監控的商品頁 */
const PRODUCT_URL = "https://www.wagashi.com.tw/products/strawberry-dafu";

/** 未設定 DATA_DIR 時的 data 目錄 */
const DEFAULT_DATA_DIR = "data";

async function main(): Promise<void> {
  const env = process.env;
  const dataDir = path.resolve(env.DATA_DIR ?? DEFAULT_DATA_DIR);
  const notifier =
    env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID
      ? createTelegramNotifier({ token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID })
      : createConsoleNotifier();

  const result = await runWatch({
    fetchRawProduct: async () => (await fetchRawProduct(PRODUCT_URL)).raw,
    store: createDataStore(dataDir),
    notifier,
    now: () => new Date(),
    trigger: resolveTrigger(env),
    githubRunId: env.GITHUB_RUN_ID ?? null,
    productUrl: PRODUCT_URL,
  });

  // 通知失敗時讓 job 失敗，在 Actions 上看得到；觀測失敗由告警規則處理，不讓 job 失敗
  if (result.run.errorKind === "notifyFailed") process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
