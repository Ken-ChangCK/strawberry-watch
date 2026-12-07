# strawberry-watch

監控[菓森林草莓大福](https://www.wagashi.com.tw/products/strawberry-dafu)，用 Telegram 通知：

- 📅 開賣時間（`available_start_time`）變更
- 🆕 新取貨日上架
- 🍓 任一取貨日從售完變成有貨
- ⚠️ 連續 3 次抓取失敗／✅ 恢復

GitHub Actions 每 5 分鐘執行一次，狀態與歷史紀錄 commit 到 `data/`（`state.json`、`history.csv`）。只查詢，不下單。

## 設定 Telegram

1. 在 Telegram 找 `@BotFather`，送 `/newbot` 建立 bot，取得 token
2. 對新 bot 傳任意一則訊息
3. 開 `https://api.telegram.org/bot<TOKEN>/getUpdates`，找 `chat.id`
4. Repo → Settings → Secrets and variables → Actions，新增 `TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID`

未設定 secrets 時為 dry-run，通知只印在 Actions log。

## 本機

```bash
npm ci
npx playwright install chromium
npm test
npm start
```
