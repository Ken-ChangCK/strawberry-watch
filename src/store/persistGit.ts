import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** push 失敗（例如遠端有新 commit）時的重試次數 */
const PUSH_RETRIES = 1;

/** data branch 的遠端名稱 */
const REMOTE_NAME = "origin";

type GitRunner = (...args: string[]) => Promise<{ stdout: string; stderr: string }>;

export interface GitPersisterOptions {
  /** data branch 的工作目錄 */
  cwd: string;
  /** commit 訊息；會在後面加上 ISO 時間 */
  messagePrefix: string;
  now: () => Date;
  log?: (line: string) => void;
}

/**
 * 建立把 data 目錄 commit 並 push 的 persist 函數。
 * - 沒有變更時不 commit，但仍會 push 先前未推上的 commit
 * - push 失敗時 `pull --rebase` 後重試 1 次；仍失敗則拋出
 * - 以 `execFile` 傳入參數陣列，不經過 shell
 */
export function createGitPersister(options: GitPersisterOptions): () => Promise<void> {
  const log = options.log ?? console.log;
  const git: GitRunner = (...args) => execFileAsync("git", args, { cwd: options.cwd });

  return async () => {
    await git("add", "--all");
    if (await hasStagedChanges(git)) {
      await git("commit", "--quiet", "--message", `${options.messagePrefix} ${options.now().toISOString()}`);
    }
    // 明確指定遠端與 branch，不依賴 upstream 設定（actions/checkout 不一定會設）
    const { stdout } = await git("rev-parse", "--abbrev-ref", "HEAD");
    const branch = stdout.trim();
    for (let attempt = 0; ; attempt++) {
      try {
        await git("pull", "--rebase", "--quiet", REMOTE_NAME, branch);
        await git("push", "--quiet", REMOTE_NAME, `HEAD:${branch}`);
        return;
      } catch (error) {
        if (attempt >= PUSH_RETRIES) throw error;
        log(`保存資料失敗，重試中：${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
}

async function hasStagedChanges(git: GitRunner): Promise<boolean> {
  try {
    await git("diff", "--cached", "--quiet");
    return false;
  } catch (error) {
    // `git diff --quiet` 有差異時 exit code 為 1，其他 exit code 是真的錯誤
    if (typeof error === "object" && error !== null && "code" in error && error.code === 1) return true;
    throw error;
  }
}
