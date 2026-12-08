import { ObservationError } from "src/domain/errors.js";
import type { Notifier, OutgoingMessage } from "src/notify/notifier.js";

/** Telegram 單則訊息長度上限 */
const TELEGRAM_MAX_LENGTH = 4096;

const TELEGRAM_API_BASE = "https://api.telegram.org";

export interface TelegramConfig {
  token: string;
  chatId: string;
  /** 測試時注入；預設為全域 fetch */
  fetchImpl?: typeof fetch;
}

/**
 * Telegram Bot 通知器。
 * 錯誤訊息只含 HTTP 狀態與 Telegram 的 description，不含 token 或請求網址。
 */
export function createTelegramNotifier(config: TelegramConfig): Notifier {
  const fetchImpl = config.fetchImpl ?? fetch;
  return {
    async send(message: OutgoingMessage) {
      let response: Response;
      try {
        response = await fetchImpl(`${TELEGRAM_API_BASE}/bot${config.token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: config.chatId,
            text: message.text.slice(0, TELEGRAM_MAX_LENGTH),
            disable_notification: message.silent,
            disable_web_page_preview: true,
          }),
        });
      } catch (error) {
        // 底層錯誤訊息可能含請求網址（內有 token），只保留錯誤類型
        const errorName = error instanceof Error ? error.name : "UnknownError";
        throw new ObservationError("notifyFailed", `Telegram 連線失敗（${errorName}）`);
      }
      if (!response.ok) {
        const description = await readDescription(response);
        throw new ObservationError("notifyFailed", `Telegram 發送失敗：HTTP ${response.status}${description}`);
      }
    },
  };
}

/** 未設定 Telegram 時使用：只印在 console */
export function createConsoleNotifier(log: (line: string) => void = console.log): Notifier {
  return {
    async send(message: OutgoingMessage) {
      log(`[dry-run 通知${message.silent ? "（靜音）" : ""}]\n${message.text}`);
    },
  };
}

async function readDescription(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { description?: unknown };
    return typeof body.description === "string" ? ` ${body.description}` : "";
  } catch {
    return "";
  }
}
