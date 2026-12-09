import path from "node:path";
import { resolveTrigger } from "src/cli/resolveTrigger.js";
import { createConsoleNotifier, createTelegramNotifier } from "src/notify/telegram.js";
import { runWatchSession } from "src/pipeline/watchSession.js";
import { createShoplineSession } from "src/source/shoplineSource.js";
import { createDataStore } from "src/store/dataStore.js";
import { createGitPersister } from "src/store/persistGit.js";

/** 監控的商品頁 */
const PRODUCT_URL = "https://www.wagashi.com.tw/products/strawberry-dafu";

/** 未設定 DATA_DIR 時的 data 目錄 */
const DEFAULT_DATA_DIR = "data";

/** data branch 的 commit 訊息前綴 */
const DATA_COMMIT_PREFIX = "data: observations";

async function main(): Promise<void> {
  const env = process.env;
  const dataDir = path.resolve(env.DATA_DIR ?? DEFAULT_DATA_DIR);
  const notifier =
    env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID
      ? createTelegramNotifier({ token: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID })
      : createConsoleNotifier();

  const now = () => new Date();
  // 只有明確開啟時才 commit 並 push（data 目錄須為 data branch 的 worktree）；本機預設不動 git
  const persist =
    env.DATA_GIT_PERSIST === "true"
      ? createGitPersister({ cwd: dataDir, messagePrefix: DATA_COMMIT_PREFIX, now })
      : async () => {};
  const source = createShoplineSession();

  try {
    const results = await runWatchSession({
      fetchRawProduct: async () => (await source.fetchRawProduct(PRODUCT_URL)).raw,
      store: createDataStore(dataDir),
      notifier,
      now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      persist,
      trigger: resolveTrigger(env),
      githubRunId: env.GITHUB_RUN_ID ?? null,
      productUrl: PRODUCT_URL,
    });

    // 通知失敗時讓 job 失敗，在 Actions 上看得到；觀測失敗由告警規則處理，不讓 job 失敗
    if (results.some((result) => result.run.errorKind === "notifyFailed")) process.exitCode = 1;
  } finally {
    await source.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
