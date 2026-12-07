/** Telegram 單則訊息長度上限 */
const TELEGRAM_MAX_LENGTH = 4096;

/**
 * 發送 Telegram 訊息。
 * 未設定 `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` 時只印在 console（dry-run）。
 * 發送失敗會拋錯，讓呼叫端不要儲存狀態，下次執行再重送。
 */
export async function sendNotification(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.log(`[dry-run 通知]\n${text}`);
    return;
  }
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, TELEGRAM_MAX_LENGTH),
      disable_web_page_preview: true,
    }),
  });
  if (!response.ok) {
    throw new Error(`Telegram 發送失敗：HTTP ${response.status} ${await response.text()}`);
  }
}
