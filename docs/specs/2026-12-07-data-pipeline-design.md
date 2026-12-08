# strawberry-watch 資料管線化 Design Spec

## 狀態

已核准 v4（2026-12-08）。v4 變更：追蹤開賣結束時間（`available_end_time`，新增 `saleEndChanged` 事件）與商品標題（`productFieldChanged` 的 `title` 欄位），洞察納入開賣時段起訖。v3（2026-12-08）：GitHub 原生排程實測 12 小時 0 次觸發，主要觸發改為外部排程（cron-job.org 呼叫 `workflow_dispatch`），GitHub cron 降為備援並納入量測。v2（2026-12-07）：「排程開賣」改列為待驗證假設、平常觀測頻率改為 15 分鐘、data branch 定位修正、新增 cron 延遲實驗、新增開賣時段退避與壅塞通知。

## 背景

strawberry-watch 目前是一支 GitHub Actions 排程程式（每 5 分鐘）：用 Playwright 取得菓森林「草莓大福 8 入」商品頁原始 HTML，解析 Shopline 內嵌的 `app.value('product', {...})` JSON，與上次狀態比對，有變化就透過 Telegram Bot 通知，並把 `data/state.json`、`data/history.csv` commit 回 `main`。

Spike 期間的關鍵發現：

- 每個 variation 是一個**取貨日**（12/9–12/20）。商品設有 `available_start_time`（Shopline 的商品開賣時間，2026-12-07 18:00 台灣時間），當天 20:26 觀察時 12 個取貨日已全數售完。
- **假設（待驗證）**：店家以「排定開賣時間、分批釋出取貨日」的方式販售。目前有兩筆開賣紀錄：2026-12-07 18:00（台灣時間，未設結束時間）與 2026-12-08 18:00（結束時間 2026-12-09 06:00）；兩次取貨日都是 12/9–12/20，2026-12-08 20:17 觀察時全部為 0。是否每天 18:00 開賣、每批釋出多少，要持續觀測才能確認。本 Spec 的設計不依賴固定週期。
- 2026-12-08 的變更也改了商品標題（「草莓大福8入」→「【5盒組】草莓大福8入」）與 `available_end_time`（null → 2026-12-08T22:00:00Z），兩者在 v3 都不在追蹤範圍內。
- 商品 JSON 有 85 個頂層欄位，原始大小約 22.6 KB，gzip 後約 2.7 KB。
- GitHub Actions runner 的 IP 沒有被 Shopline 的 site busy 頁擋下。
- **GitHub 原生排程不可靠**：workflow 於 2026-12-07 12:30 UTC 推送（`*/5 * * * *`、預設 branch、public、狀態 `active`），到 2026-12-08 00:50 UTC 約 12 小時內排程觸發 0 次，`workflow_dispatch` 則正常。GitHub Actions 服務狀態正常。GitHub 社群有新 repo 排程從未觸發、或延遲 8–14 小時的回報（community discussions #202602、#201738），官方文件只說明排程可能延遲或被丟棄。

此專案將作為作品集，主軸是**資料工程**：證明能把一個真實、不穩定的外部資料來源，做成可追溯、可重算、可量測的資料管線，並從中產出洞察。

## 核心問題

1. **產品面**：目前只通知「開賣時間變了」，使用者仍可能錯過開賣時刻；5 分鐘且會延遲的 cron，在開賣和退單釋出的時段解析度不足。
2. **資料面**：目前只保存「比對後的結論」（state + history），原始資料一旦丟棄，比對邏輯改版或發現 bug 時無法重算；也沒有量測系統本身的可靠性，洞察無從談起。

## 目標

- G1：使用者能在每次開賣前準時收到提醒，並在開賣時段以秒級解析度偵測庫存變化。
- G2：保存原始觀測資料，所有衍生資料（事件、狀態、洞察）都能由原始資料**確定性地重算**。
- G3：明確區分失敗類型（被擋、格式改版、網路、通知失敗），格式改版不會默默產生錯誤資料。
- G4：量測系統本身：執行成功率、排程間隔、偵測解析度。
- G5：產出開賣洞察（例如每次開賣多久售完、各取貨日的銷售曲線），作為之後儀表板與文章的資料來源。
- G6：設計決策可追溯（ADR），程式碼有 CI 保護。

## 非目標

- 自動加入購物車或自動結帳。
- 多商品、多店家、多平台支援（保留介面邊界，但不實作第二個來源）。
- GitHub Pages 儀表板與文章：另開 Spec，以本 Spec 的產出（insights）為輸入。
- 通知分享給多人（Telegram 頻道）：獨立的小任務，不在此範圍。
- 外部資料庫或付費服務；維持零成本。

## 使用者與使用情境

- **使用者本人**：沒空整天盯著網頁，想在開賣前收到提醒、開賣當下得知哪個取貨日有貨。
- **作品集讀者**（面試官、同行）：從 repo、ADR 與之後的儀表板，理解資料管線的設計與取捨。

## 名詞

| 名詞                    | 定義                                                                  |
| ----------------------- | --------------------------------------------------------------------- |
| Observation（觀測）     | 一次抓取嘗試的結果，成功或失敗都算                                    |
| Snapshot（快照）        | 一次成功觀測取得的原始商品 JSON（未經修改）                           |
| Content hash            | 快照經正規化（key 排序、排除易變欄位）後的 SHA-256，用來去重          |
| Event（事件）           | 比對兩個連續的不同快照後得到的領域變化，例如 `variantQuantityChanged` |
| State（狀態）           | 由事件依序推算出的當前狀態，是衍生資料                                |
| Drop（一批開賣）        | 一個 distinct 的 `available_start_time` 值，以及隨之釋出的取貨日      |
| Sale window（開賣時段） | 開賣時間前後的加速監控區間                                            |
| Run（執行紀錄）         | 每次觀測的系統層紀錄：觸發方式、時間、耗時、結果、錯誤類型            |
| Replay（重算）          | 只用快照重新產生全部事件、狀態與洞察                                  |

## 需求

### 產品

- R1 開賣前提醒：已知下一次開賣時間時，在開賣前 60 分鐘與 15 分鐘各發一次 Telegram 提醒；每個開賣時間的每個提醒點最多發一次。開賣時間已過才得知的，不補發提醒。
- R0 平常觀測：不在開賣時段時，每 15 分鐘觀測一次，主要目的是得知下一次開賣時間與退單釋出。觸發來源見 R16。
- R2 開賣時段加速：進入開賣時段（開賣前 30 分鐘到開賣後 30 分鐘）時，同一個 job 內改為約每 20 秒觀測一次，直到時段結束。
- R3 有貨通知：開賣時間已到，且某個取貨日的數量從 0 變成大於 0 時，立即通知（含取貨日、數量、連結）。開賣前的數量變化只記錄，並在提醒中呈現「本批釋出量」。
- R4 通知分級：有貨通知要響鈴；開賣時間更新、開賣結束時間更新、商品欄位變動（含標題）等資訊性通知靜音（`disable_notification`）。開賣前提醒的內容包含開賣結束時間（已設定時）。
- R4a 壅塞通知：開賣時段內第一次觀測到 `blocked`（site busy）時，立即通知「網站壅塞中，請手動刷新」（響鈴）；同一個開賣時段只通知一次，恢復時發一則靜音通知。

### 資料

- R5 快照封存：每次成功觀測都要記錄 content hash；hash 與上一個快照不同時，才封存原始 JSON（gzip）。
- R6 事件紀錄：事件為 append-only，帶 schema 版本、確定性 id、觀測時間，以及前後快照的 hash。已寫入的事件不修改。
- R7 State 是衍生資料：state 只能由事件推算，不能被獨立修改。
- R8 Replay：提供指令，只用快照重建事件、狀態與洞察，結果必須和已存的事件逐筆相同（確定性）。
- R9 Schema 驗證：用 zod 驗證快照中本系統依賴的欄位；驗證失敗歸類為 `schemaMismatch`，不產生事件，並告警。
- R10 執行紀錄：每次觀測寫一筆 run 紀錄，包含觸發方式（`external`、`schedule`、`manual`、`salePoll`）、GitHub run id、開始時間、耗時、結果、錯誤類型、快照 hash。
- R11a 重試與退避：
  - 開賣時段：不做立即重試，下一輪觀測即為重試；連續失敗時間隔依序拉長為 20 → 40 → 60 秒（上限 60 秒），成功後回到 20 秒。
  - 平常時段：`network` 類錯誤在 10 秒後重試 1 次；`blocked`、`schemaMismatch` 不重試。
- R11 錯誤分類：`blocked`（site busy 或沒有商品資料）、`schemaMismatch`、`network`（逾時或 HTTP 錯誤）、`notifyFailed`。連續 3 次觀測失敗就告警，恢復時通知，延續現有行為。
- R12 洞察：由事件與 run 紀錄重算出 `insights.json`，內容至少包括：
  - 每批開賣：開賣時間、開賣結束時間（已設定時）、釋出的取貨日與數量、第一個與最後一個取貨日售完的觀測時間（附偵測解析度）、各取貨日的數量隨時間曲線
  - 開賣規律：歷次開賣時間與結束時間的列表，附台灣時間的星期與時刻，以及相鄰兩批的間隔
  - 退單釋出：次數，以及從有貨到售完的時間
  - 開賣時段的網站壅塞：第一次與最後一次 `blocked` 的時間、壅塞總時長
  - 系統：成功率、各錯誤類型次數、排程間隔分布（p50/p90/p99）、推估被跳過的排程次數、cron 實際延遲分布（來自 R15）

### 工程

- R13 CI：push 到 `main` 或開 PR 時，執行型別檢查與測試，其中包含以真實快照 fixture 做的 replay 黃金測試。
- R14 ADR：至少記錄以下決策：執行環境與觸發方式（GitHub Actions 加外部排程 vs 原生 cron vs VPS）、資料來源（內嵌 JSON vs DOM）、資料存放（git scraping 與獨立 data branch）、快照加事件紀錄模型、不做自動下單與觀測頻率上限。
- R15 cron 延遲實驗：另設一條稀疏排程（每小時第 7 分與第 37 分），每次只記錄 `github.event.schedule` 與實際開始時間後結束，用來量測 GitHub cron 的單次延遲。
- R16 外部排程觸發：
  - 主要觸發：cron-job.org 每 15 分鐘（非整點分鐘）以 GitHub REST API 呼叫 `watch` workflow 的 `workflow_dispatch`，帶入 input `trigger=external`；使用者手動觸發時 input 預設為 `manual`。
  - 備援：`watch` workflow 保留 GitHub 原生 `schedule`（每 15 分鐘、非整點，與外部排程錯開分鐘），觸發方式記為 `schedule`。兩者重疊時由 workflow concurrency 串行執行，重複觀測因 hash 去重不產生重複資料。
  - 憑證：fine-grained personal access token，只限 `strawberry-watch` 這個 repo，權限只有 Actions read and write，設定到期日；只存在 cron-job.org 的請求設定中，不進入 repo、Secrets 或任何 log。
  - 失敗偵測：啟用 cron-job.org 的執行失敗 Email 通知（API 非 2xx，例如 token 過期或失效）。

## Proposed Design

### 整體架構

```
            ┌──── GitHub Actions（外部排程 15 分鐘為主、GitHub cron 備援、手動）────┐
            │                                                               │
 商品頁 ──▶ Fetcher ──▶ Parser + zod ──▶ Snapshot store ──▶ Differ ──▶ Event log
 (Playwright)  │ 失敗            │ schemaMismatch     (hash 去重)     (純函數)    │
               ▼                 ▼                                             ▼
            Run log ◀─────── 錯誤分類                          State projection（fold）
                                                                               │
                                     Notifier ◀── 通知規則（事件 + 時間 → 訊息）◀┘
                                     (Telegram，冪等紀錄)
 Replay：Snapshot store ──▶ Differ ──▶ Event log' ──▶ 比對 Event log；Insights builder ──▶ insights.json
```

### 資料存放：獨立 `data` branch

- 程式碼留在 `main`；所有資料放在 orphan branch `data`，workflow 另外 checkout 到 `./data`。
- 定位：這是 **git scraping**（以 Actions 定期抓取並把資料 commit 回 repo）的變化做法。主流做法是直接 commit 到 `main`；本專案改用獨立 branch，概念同 `gh-pages` 以專用 branch 存放產出。
- 理由：每次執行都會寫 run 紀錄，開賣時段每 5 分鐘還會 commit 一次，若 commit 到 `main` 會淹沒程式碼歷史；`data` branch 也能直接作為之後 GitHub Pages 的資料來源。
- 代價：workflow 需要 checkout 兩次（程式碼與資料），push 時要處理 data branch 的衝突。
- 檔案配置：

```
data/                         (data branch root)
  snapshots/YYYY/MM/<hash>.json.gz   原始商品 JSON（去重後）
  observations/YYYY-MM.jsonl         每次成功觀測：時間 + hash（用來還原時間軸）
  events/YYYY-MM.jsonl               領域事件（append-only）
  runs/YYYY-MM.jsonl                 執行紀錄（成功與失敗）
  cron-probe/YYYY-MM.jsonl           cron 延遲實驗紀錄（R15）
  notifications/YYYY-MM.jsonl        已發送通知（冪等鍵）
  state.json                         衍生：目前狀態 + 最後處理的 hash
  insights.json                      衍生：洞察
  legacy/                            舊版 state.json、history.csv
```

- 依月分檔，單檔不會無限成長。原始快照只在內容變化時寫入：估計一般日子幾乎不會新增，開賣日新增數十筆，每筆約 3 KB。

### 正規化與 content hash

- 正規化：遞迴排序 key、排除「易變欄位清單」，再序列化後算 SHA-256。
- 易變欄位清單一開始是空的。觀測期間若發現內容沒有實質變化，hash 卻一直在變，就把那些欄位加入清單（見「未決問題」）。封存的永遠是原始 JSON，清單只影響去重。

### 事件模型

| 事件                     | 觸發條件                                                                                      | payload              |
| ------------------------ | --------------------------------------------------------------------------------------------- | -------------------- |
| `snapshotBaseline` | 第一個快照 | 標題、開賣時間、開賣結束時間、追蹤欄位、取貨日清單 |
| `saleScheduleChanged`    | `available_start_time` 改變                                                                   | from, to             |
| `saleEndChanged` | `available_end_time` 改變 | from, to |
| `variantAdded`           | 出現新的 variation key                                                                        | 取貨日、數量         |
| `variantRemoved`         | variation key 消失                                                                            | 取貨日               |
| `variantQuantityChanged` | 數量改變                                                                                      | 取貨日、from、to     |
| `productFieldChanged` | 監控欄位改變：`title`（繁中標題）、`max_order_quantity`、`price`、`schedule_publish_at`、`status`、描述摘要的 hash | field、from、to |

- 事件 id = hash(觀測時間, 前一個快照的 hash, 後一個快照的 hash, type, 主體 key)。觀測時間來自 observations 紀錄，所以 replay 時 id 相同；納入觀測時間是因為同一組前後 hash 會重複出現（例如釋出 → 售完 → 再釋出 → 再售完），只用 hash 會讓兩次事件 id 相同，導致第二次通知被誤判為已發送。（2026-12-08 於 T3 修正，經使用者同意）
- 「有貨」「售完」不是事件，而是通知規則或洞察對 `variantQuantityChanged` 的解讀。保留完整的數量變化，才畫得出銷售曲線。
- 每筆事件帶 `schemaVersion`。事件格式改版時遞增版本，並寫 migration 或用 replay 重建。

### State projection

- `state = events.reduce(apply, emptyState)`，包含：最後處理的快照 hash、開賣時間、各取貨日數量、監控欄位目前的值。
- 告警相關的 `consecutiveErrors` 由 run 紀錄推算，不存在事件裡。

### 執行流程（一次 job）

1. 讀取 `state.json`，和本月 notifications 紀錄。
2. 決定模式：如果現在落在某一批開賣的 sale window 內，進入加速迴圈；否則只觀測一次。
3. 每次觀測：抓取、解析、zod 驗證、計算 hash；hash 和上一次不同時封存快照、比對產生事件、更新 state；寫入 run 與 observation 紀錄。
4. 套用通知規則（事件加上現在時間），對尚未發送的冪等鍵發出通知，成功後寫入 notifications 紀錄。
5. 加速迴圈中，每隔約 5 分鐘把資料 commit 並 push 到 `data` branch 一次，結束時再 commit 一次，避免 job 中途死掉時遺失資料。

### 通知規則（純函數）

- 輸入：本輪新增的事件、state、現在時間、已發送的冪等鍵。輸出：要發送的訊息清單。
- 冪等鍵範例：`reminder:<startTime>:60`、`reminder:<startTime>:15`、`event:<eventId>`、`errorAlert:<firstFailedRunId>`。
- 開賣前提醒的內容：開賣時間、倒數時間、本批取貨日與釋出量。

### 排程延遲量測

GitHub 文件說明高負載時排程會延遲、甚至被丟棄，整點負載最高，但沒有給具體數字。量測分兩部分：

- **cron 延遲實驗（R15）**：獨立 workflow，排程為每小時第 7 分與第 37 分。排程時刻取「`github.event.schedule` 對應、且不晚於實際開始時間的最近一個時刻」。間隔是 30 分鐘，所以 30 分鐘內的延遲都能精確算出；超過 30 分鐘的視為無法歸屬並另外計數。每次執行只寫一筆紀錄，約數秒。
- **外部排程間隔**：連續兩次 `external` 觸發的間隔分布（理想值 900 秒），以及推估被跳過的次數（間隔 ≥ 1800 秒時，計為 ⌊間隔 / 900⌋ − 1 次）。
- **GitHub 原生排程**：備援 `schedule` 觸發與 R15 實驗共同提供「repo 建立後第一次原生排程觸發的時間」、觸發次數相對於理論次數的比例，以及間隔分布。原生排程若始終不觸發，這些指標如實呈現為 0，本身就是量測結果。

### 偵測解析度

洞察中的時間點都附上解析度，例如「12/9 售完，觀測於 18:03:20，前一次觀測在 18:03:00，解析度 20 秒」。不宣稱知道真正的售完時刻。

### 模組邊界

| 模組              | 職責                                        | 副作用   |
| ----------------- | ------------------------------------------- | -------- |
| `source/shopline` | 抓頁（Playwright）、截出商品 JSON、zod 驗證 | 網路     |
| `normalize`       | 正規化、算 hash                             | 無       |
| `diff`            | 兩個快照 → 事件清單                         | 無       |
| `projection`      | 事件 → state                                | 無       |
| `rules`           | 事件、state、時間 → 通知清單                | 無       |
| `insights`        | 事件與 runs → insights                      | 無       |
| `store`           | 讀寫 data 目錄（JSONL、gzip）               | 檔案系統 |
| `notify`          | Telegram                                    | 網路     |
| `cli`             | `watch`、`replay`、`insights` 指令          | 編排     |

純函數模組不得依賴 `store`、`notify`、`source`，以確保 replay 與測試的確定性。`source` 對外只暴露「取得原始商品 JSON」的介面，這是未來擴充其他平台的接點（本 Spec 不實作第二個來源）。

## 驗證、錯誤與邊界案例

- 抓到 site busy 頁或沒有商品資料：`blocked`，不封存快照、不產生事件。在開賣時段內觸發 R4a 壅塞通知與 R11a 退避。
- zod 驗證失敗：`schemaMismatch`。原始 HTML 中截出的 JSON 仍封存到 `quarantine/`，方便事後分析，但不進入事件管線。
- 通知發送失敗：`notifyFailed`。冪等鍵不寫入，下一輪會重送；事件照常保存（事件與通知解耦）。
- 同一批開賣時間在 sale window 進行中被改期：以新時間重新判斷 sale window，舊時間的提醒冪等鍵不影響新時間。
- Job 逾時或被取消：最多遺失最後一次 commit 之後的資料（≤ 5 分鐘）。下一輪會從最新快照接續比對，事件不會重複，因為 id 是確定性的。
- 推送 `data` branch 時發生衝突（同時有兩個 job）：workflow 已設 concurrency 限制，只會有一個 job 在跑；push 失敗時先 rebase 再重試一次，再失敗就讓該次 job 失敗。

## 安全與隱私

- Telegram token 與 chat id 只放在 GitHub Secrets，不寫進任何資料檔或 log。
- cron-job.org 持有的 GitHub token 只限本 repo、只有 Actions 權限。外洩時的影響範圍：可觸發、取消、重跑或刪除本 repo 的 workflow run，以及停用或啟用 workflow；無法讀寫程式碼、Secrets 或其他 repo。對策：設定到期日、外洩時立即在 GitHub 撤銷並重建。
- cron-job.org 帳號由使用者自行建立與管理；本專案不保存其帳密。
- `data` branch 公開：裡面是公開商品頁的原始資料與衍生資料，不包含任何個人資料。店家銷售速度會被公開，之後的儀表板只呈現匯總數字（記入儀表板 Spec 的考量）。
- 觀測頻率：平常每 15 分鐘一次；開賣時段約每 20 秒一次，持續約 60 分鐘，最多約 180 次請求，網站壅塞時依退避降低。這是本專案對店家伺服器負載的上限，記入 ADR。cron 延遲實驗不存取店家網站。
- 不繞過任何驗證碼或排隊機制。被擋時降級為 `blocked` 並告警。

## 相容性與 Migration

- 現有 `main` 上的 `data/state.json`、`data/history.csv` 搬到 `data` branch 的 `legacy/`，並從 `main` 移除；workflow 不再 commit 到 `main`。
- 新管線第一次執行會產生 `snapshotBaseline` 事件。因為 legacy 裡已經有狀態，這次不發「開始監控」通知。
- Telegram secret 名稱維持不變。

## 限制、依賴與風險

| 風險                                                               | 影響                                              | 對策                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 快照內有易變欄位，導致每輪 hash 都不同                             | 快照數量暴增，事件不受影響                        | 觀測後加入易變欄位清單；封存前監控每日新增量                                                                                            |
| 加速迴圈讓 job 跑到約 60 分鐘                                      | Public repo 不收費；若 repo 改 private 會耗盡額度 | ADR 記錄；常數可調整                                                                                                                    |
| 「排程開賣」假設不成立（例如不定時補貨）                           | 開賣前提醒與 sale window 用不到                   | 平常觀測與 R3 有貨通知仍然有效；觀測兩週後重新評估                                                                                      |
| GitHub 原生排程長時間不觸發（實測 12 小時 0 次） | 只靠原生排程時監控完全停擺 | 改以外部排程為主（R16），原生排程降為備援並量測 |
| 開賣前的數量語意不明（開賣前是否已大於 0？）                       | 「有貨」判斷錯誤                                  | R3 以開賣時間是否已到作為前提；下一批開賣時驗證                                                                                         |
| 外部排程服務停擺或 token 過期 | 主要觸發中斷 | cron-job.org 失敗 Email 通知；GitHub cron 備援；token 到期前更新 |
| 觸發延遲導致錯過 sale window 的開頭 | 開賣前 15 分鐘的提醒可能晚到 | sale window 從開賣前 30 分鐘開始；外部排程每 15 分鐘觸發，加上 workflow 排隊與啟動時間（實測約 1 分鐘），至少一次觸發落在 T−30 到 T−15 之間 |
| Shopline 改版                                                      | 管線中斷                                          | zod 驗證加分類告警，並把原始 JSON 隔離保存                                                                                              |
| 公開 repo 60 天沒有活動，排程被停用                                | 監控停止                                          | data branch 有 commit 時是否算 repo 活動，待驗證（見未決問題）                                                                          |
| 依賴：Playwright、zod、GitHub Actions、Telegram Bot API            | —                                                 | 版本鎖定在 lockfile                                                                                                                     |

## 評估過的替代方案

| 方案                                                  | 不採用的原因                                                                                    |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| SQLite 檔放進 repo                                    | 二進位檔不利於 diff 和審查；JSONL 可直接閱讀，也方便 GitHub Pages 讀取                          |
| 外部資料庫（Supabase、Turso 等）                      | 違反零成本與自足的目標；作品集讀者不容易重現                                                    |
| 每次都封存完整快照（不去重）                          | 每天約 6.5 MB 原始資料（288 × 22.6 KB），大部分重複                                             |
| 只存事件、不存快照                                    | 無法重算，失去資料工程主軸                                                                      |
| 只儲存「有貨／售完」事件                              | 失去數量曲線，洞察受限                                                                          |
| 只用 GitHub 原生 cron | 實測 12 小時 0 次觸發，社群也有長時間延遲的回報；無法支撐開賣前提醒 |
| 自架主機（Mac launchd、VPS） | Mac 要一直開機；VPS 有費用，且要另外處理部署 |
| Cloudflare Workers Cron Triggers 呼叫 `workflow_dispatch` | 可行，排程也以程式碼管理；但要多維護一個平台與部署流程。cron-job.org 免寫程式、能立即設定；日後若需要「排程即程式碼」可改用 |
| 依推測的開賣規律設定固定時段的 cron                   | 規律尚未確認；固定錯了會整批錯過，也看不到開賣時間更新。規律確認後可加為備援                    |
| 維持平常每 5 分鐘觀測                                 | 平常的目的只是得知下次開賣時間與退單釋出，15 分鐘足夠；降低店家負載與 commit 數                 |
| 失敗時立即重試多次                                    | 開賣時網站壅塞，立即重試只會加重負載；下一輪觀測已是重試                                        |
| 資料 commit 到 `main`（git scraping 主流做法）        | 開賣時段頻繁 commit 會淹沒程式碼歷史                                                            |

## 驗收條件

| #     | 條件                                                                                                                                                   | 對應      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| AC1   | 已知開賣時間 T 時，在 T−60 與 T−15 分鐘附近各收到一則提醒，內容含 T 和本批取貨日；同一個提醒不重複發送                                                 | R1        |
| AC2   | 在 sale window 內，run 紀錄顯示連續的 `salePoll` 觀測，相鄰間隔中位數 ≤ 30 秒，涵蓋 T−30 到 T+30 分鐘                                                  | R2        |
| AC3   | 開賣時間已到且某取貨日數量從 0 變成大於 0 時，收到一則響鈴通知；開賣前的數量變化不觸發有貨通知                                                         | R3、R4    |
| AC4 | 開賣時間更新、開賣結束時間更新、欄位變動（含標題）的通知為靜音 | R4 |
| AC4a | `available_end_time` 改變時產生 `saleEndChanged` 事件；標題改變時產生 `field: "title"` 的 `productFieldChanged` 事件；baseline 含標題與開賣結束時間；開賣前提醒在結束時間已設定時顯示開賣時段起訖 | R4、事件模型 |
| AC5   | 內容沒變的觀測不新增快照檔；內容有變時新增一個可解壓、與原始 JSON 相同的快照檔                                                                         | R5        |
| AC6   | 事件檔只會在結尾追加；每筆事件都有 `schemaVersion`、id、觀測時間、前後 hash                                                                            | R6        |
| AC7   | 刪除 `state.json` 後執行 replay，重建出的 state 與刪除前相同                                                                                           | R7、R8    |
| AC8   | 對 data branch 執行 replay，重建的事件與已存事件逐筆相同（id 與內容）                                                                                  | R8        |
| AC9   | 餵入缺少 `variations` 或 `quantity` 型別錯誤的 JSON 時，run 紀錄為 `schemaMismatch`，不產生事件，原始 JSON 存到 `quarantine/`                          | R9、R11   |
| AC10  | site busy 頁、網路逾時、Telegram 失敗分別被記為 `blocked`、`network`、`notifyFailed`；連續 3 次觀測失敗發出一次告警，恢復時發一次通知                  | R10、R11  |
| AC11  | Telegram 失敗後，下一輪重送同一則通知，且不產生重複事件                                                                                                | R6、R11   |
| AC12  | `insights.json` 包含每批開賣的售完時間點（附解析度）、各取貨日的數量曲線、退單釋出統計、成功率、錯誤分布、排程間隔 p50/p90/p99、推估跳過次數           | R12       |
| AC12a | 開賣時段內第一次被擋時收到一則響鈴的壅塞通知，同一時段不重複；恢復時收到一則靜音通知；`insights.json` 記錄壅塞起訖與總時長                             | R4a、R12  |
| AC12b | 開賣時段連續失敗時，run 紀錄的相鄰間隔依序約為 20、40、60、60 秒，成功後回到約 20 秒；平常時段的 `network` 錯誤在約 10 秒後重試 1 次，`blocked` 不重試 | R11a      |
| AC12c | run 紀錄中 `external` 觸發的相鄰間隔中位數在 840–960 秒之間；原生 `schedule` 備援仍保留在 workflow 中，其觸發次數與時間如實記錄 | R0、R16 |
| AC12e | repo、Secrets、data branch 與 Actions log 中都不出現 cron-job.org 使用的 GitHub token；該 token 的權限只限本 repo 的 Actions，且有到期日（於 ADR 0001 記錄設定方式，不記錄 token） | R16 |
| AC12d | cron 延遲實驗每次觸發寫入一筆紀錄（排程時刻、實際開始時間、延遲秒數）；`insights.json` 含延遲 p50/p90/p99 與無法歸屬次數                               | R15、R12  |
| AC13  | 對 PR 和 `main` 的 push 都會跑 CI（型別檢查與測試），其中包含以真實快照 fixture 做的 replay 黃金測試                                                   | R13       |
| AC14  | `docs/adr/` 中有 R14 列出的 5 份 ADR，每份包含背景、決策、替代方案、後果                                                                               | R14       |
| AC15  | `main` 不再收到資料 commit；legacy 資料保存在 `data` branch 的 `legacy/`                                                                               | Migration |
| AC16  | 任何資料檔與 Actions log 都不含 Telegram token 或 chat id                                                                                              | 安全      |

## 未決問題

1. **易變欄位**：同一商品內容在不同時間抓取，原始 JSON 是否完全相同？要觀測幾輪後才能決定易變欄位清單。
2. **開賣前的數量語意**：開賣前，取貨日的 `quantity` 是 0，還是已經是釋出量？會影響「本批釋出量」能否在提醒中呈現。要等下一批開賣才能驗證。
3. **排程停用判定**：只在 `data` branch 有 commit，是否算 repo 活動、可以避免 60 天停用？若不算，需要每月在 `main` 做一次 keepalive。
4. **開賣規律**：是否固定週期（目前兩筆都是 18:00）、店家是否提前設定下一批 `available_start_time`？由洞察的「開賣規律」列表持續累積，觀測兩週後決定要不要加固定時段排程作為備援。
5. **GitHub 原生排程何時開始觸發**（已決定不依賴它）：由備援排程與 R15 實驗持續量測，結果作為洞察與 ADR 0001 的佐證。
6. **Sale window 參數**：開賣前後 30 分鐘、每 20 秒一次是初始值。是否依實際售完速度調整，留待洞察出來後決定。
