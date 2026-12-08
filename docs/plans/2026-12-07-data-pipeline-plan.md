# strawberry-watch 資料管線化 Implementation Plan

## 狀態

已核准（2026-12-08），含新依賴 `zod`、`@vitest/coverage-v8`。2026-12-08 依 Spec v4 新增 Task 5a（使用者同意）。

## 來源 Spec

- `docs/specs/2026-12-07-data-pipeline-design.md`（已核准 v4，2026-12-08）
- 本 Plan 只拆解實作順序與工作；產品與架構決策以 Spec 為準。

## 範圍與假設

### 現況（2026-12-07 稽核）

| 項目 | 現況 |
|---|---|
| 原始碼 | `src/` 共 8 檔：`main.ts`（編排）、`fetchPage.ts`（Playwright 取 HTML）、`parseProduct.ts`（截取內嵌 JSON）、`diffSnapshot.ts`、`formatMessage.ts`、`store.ts`（`state.json`、`history.csv`）、`notify.ts`（Telegram）、`types.ts` |
| 模組系統 | `package.json` 為 `"type": "module"`；`tsconfig.json` 使用 `NodeNext`，import 需帶 `.js` 副檔名；**沒有 path alias** |
| 執行 | `tsx`；`npm start` 執行 `src/main.ts` |
| 測試 | Vitest 5（無 config 檔，使用預設），`tests/*.test.ts` 共 12 個測試；fixture 為 `tests/fixtures/product-page.html`（精簡版，只含 3 個取貨日） |
| 靜態檢查 | `npm run typecheck`（`tsc --noEmit`）；**沒有 lint** |
| CI | **沒有**；唯一的 workflow 是 `.github/workflows/watch.yml`（排程監控） |
| E2E | 不適用（沒有 Web UI）；workflow 層級的行為只能用 `workflow_dispatch` 實測 |
| 資料 | `main` 上的 `data/state.json`、`data/history.csv`，由 bot commit |

### 適用規範

依 `/Users/zhangzhekai/.agents/docs/guidelines/javascript-typescript.md`（專案沒有 `AGENTS.md` 或專案規範）：

- **引用路徑**：使用者決定新增 path alias（2026-12-07）。T1 設定後，`src/` 與 `tests/`（`tests/` 在 `tsconfig` 的 `include` 範圍內）一律用 `src/...` 引用，例如 `import { diffSnapshots } from "src/pipeline/diffSnapshots.js"`，不使用 `../` 相對路徑。
  - 設定方式已在暫存副本驗證（tsc 7、tsx、Vitest 5 皆通過）：`tsconfig.json` 加 `"paths": { "src/*": ["./src/*"] }`（TypeScript 7 不再支援 `baseUrl`，`paths` 相對於 tsconfig 所在目錄）；tsx 原生讀取 `paths`；Vitest 不會讀 `paths`，需在 `vitest.config.ts` 以 `resolve.alias` 把 `src/<path>.js` 對應到 `src/<path>.ts`。**不需要新依賴**。
- named exports、PascalCase 型別、camelCase 函式與變數、`UPPER_SNAKE_CASE` 常數，不使用 magic number（sale window、退避間隔、提醒時間點都要抽成具名常數並加 JSDoc）。
- 不使用 `any`；外部資料先當 `unknown`，再用 zod 收斂型別。
- 簡單陣列型別用 `T[]`，複雜 inline 物件用 `Array<{...}>`。
- 批次處理（replay、insights）必須輸出 `[i/N]` 進度與完成狀態，且 log 不含 token 或 chat id。
- 新依賴依規範需人工批准，並建立至少 85% 的適用測試覆蓋（見下方「需要批准的依賴」）。
- Commit 使用 Conventional Commits；每次 commit、push、建立 branch 都需另外取得使用者授權。

### 需要批准的依賴（Task 1 執行前）

| 套件 | 類型 | 用途 | 風險 |
|---|---|---|---|
| `zod` | runtime | R9 商品 schema 驗證（Spec 已核准使用 zod） | 純 TS、無原生依賴，成熟穩定 |
| `@vitest/coverage-v8` | dev | 量測覆蓋率，滿足規範「新依賴需 85% 覆蓋」的檢核 | 只在開發和 CI 使用，與 Vitest 版本必須一致 |

不新增 lint 工具（不在 Spec 範圍內）。

### 測試分層

- **單元**（大部分）：normalize、diff、projection、rules、退避、insights、cron 延遲計算，全部是注入時間的純函數。
- **整合**：`watch` 流程以假的商品來源、假的通知器、假時鐘，搭配暫存的 data 目錄執行；store 用暫存目錄測試。
- **黃金測試**：以真實商品 JSON 組成的快照序列 fixture 執行 replay，結果必須等於預期的事件檔。
- **實測**（無法自動化的部分）：workflow 的 checkout、push、排程，以 `workflow_dispatch` 執行並人工檢查；開賣時段的實際表現要等下一批開賣才能驗證。

### 假設

- GitHub 原生排程已決定不依賴（Spec v3）：主要觸發為 cron-job.org 呼叫 `workflow_dispatch`，原生 `schedule` 為備援。cron-job.org 帳號與 GitHub fine-grained token 由使用者在 T8 自行建立。
- 開賣前的 `quantity` 語意（Spec 未決問題 2）不影響實作：R3 以「開賣時間已到」為前提，資料照樣記錄。
- 易變欄位清單一開始為空（Spec 未決問題 1），實作需保留可設定的清單。

## 依賴總覽

```
T1 ─┬─ T2 ─┐
    ├─ T3 ─┼─ T5 ── T5a ── T6 ── T7 ── T8 ── T11 ── T13
    └─ T4 ─┘                    │
           ├─ T9 ───────────────┤
           └─ T10 ──────────────┘
T12（ADR）可隨時進行；README 部分在 T8 之後
```

| 群組 | Tasks | 說明 |
|---|---|---|
| 第一批 | T1 | 依賴與 CI，所有 task 的前置條件 |
| 第二批（可平行） | T2、T3、T4、T12 | 檔案互不重疊 |
| 第三批 | T5 → T5a | 串起管線的 tracer bullet；再補上 Spec v4 的開賣結束時間與標題追蹤 |
| 第四批（可平行） | T6、T9、T10 | T6 修改 `rules.ts` 與 `watch.ts`；T9、T10 只新增各自的 CLI 和模組 |
| 串行 | T7 → T8 → T11 → T13 | T7、T8 修改 `watch.ts` 與 workflow；T8 牽涉遠端 branch 與資料遷移 |

## 追溯矩陣

| Spec 項目 | Tasks |
|---|---|
| R0 平常 15 分鐘 | T8 |
| R16 外部排程觸發 | T5（trigger 紀錄）、T8、T10（間隔量測） |
| R1 開賣前提醒 | T6 |
| R2 開賣時段加速 | T7 |
| R3 有貨通知 | T6 |
| R4 通知分級 | T6 |
| R4a 壅塞通知 | T6、T7 |
| R5 快照封存 | T3、T4、T5 |
| R6 事件紀錄 | T3、T4 |
| R7 State 為衍生 | T3、T9 |
| R8 Replay | T9 |
| R9 Schema 驗證 | T2、T5 |
| R10 執行紀錄 | T4、T5 |
| R11 錯誤分類 | T2、T5 |
| R11a 重試與退避 | T7 |
| R12 洞察 | T10 |
| R13 CI | T1、T9 |
| R14 ADR | T12 |
| R15 cron 延遲實驗 | T10、T11 |
| 安全（AC16） | T5、T13 |
| Migration（AC15） | T5、T8 |
| AC1 | T6、T13 |
| AC2 | T7、T13 |
| AC3、AC4 | T6 |
| AC4a | T5a、T6（提醒中的開賣時段） |
| AC5 | T3、T4、T5 |
| AC6 | T3、T4 |
| AC7、AC8 | T9 |
| AC9 | T2、T5 |
| AC10、AC11 | T5 |
| AC12 | T10 |
| AC12a | T6、T7、T10 |
| AC12b | T7 |
| AC12c | T8、T10 |
| AC12e | T8、T13 |
| AC12d | T10、T11 |
| AC13 | T1、T9 |
| AC14 | T12 |
| AC15 | T8 |
| AC16 | T5、T13 |

## Tasks

## Task 1: 依賴與 CI 基礎

Parallel: ❌

Depends:

- None

### 目的

安裝已批准的依賴，讓每次 push 到 `main` 和每個 PR 都自動跑型別檢查、測試與覆蓋率。

### 檔案

- 修改：`package.json`、`package-lock.json`（新增 `zod`、`@vitest/coverage-v8`；新增 `test:coverage` script）
- 修改：`tsconfig.json`（新增 `paths`）
- 修改：`src/*.ts`、`tests/*.test.ts` 既有的相對引用改為 `src/...` alias
- 新增：`vitest.config.ts`（`resolve.alias`：`/^src\/(.*)\.js$/` → `src/$1.ts`；coverage 設定：只計算 `src/`，排除 `src/cli/` 與 Playwright 抓取模組；threshold 85%，先只報告不擋）
- 新增：`.github/workflows/ci.yml`（觸發：`push` 到 `main` 與 `pull_request`；步驟：`npm ci` → `npm run typecheck` → `npm run test:coverage`；不需要 Playwright 瀏覽器）

### 步驟

1. 取得使用者對兩個依賴的批准後再安裝。
2. 設定 path alias（`tsconfig.json`、`vitest.config.ts`），把既有引用改為 alias；確認 `npm run typecheck`、`npm test`、`npm start`（dry-run）都正常。
3. 新增 `test:coverage` script，確認現有 12 個測試仍通過。
4. 新增 `ci.yml`。由於 bot 不再 commit 到 `main`（T8 之後），CI 不會被資料 commit 觸發；T8 之前若被觸發也無害。

### 驗證

- 方法：本機執行 `npm run typecheck`、`npm run test:coverage`；push 後檢查 Actions 的 `ci` workflow。
- 預期：型別檢查通過、12 個既有測試通過並產出覆蓋率報告；`src/`、`tests/` 中沒有 `../` 引用；`ci` workflow 成功。

### Spec Coverage

- R13、AC13（CI 部分）；規範的新依賴覆蓋率要求；規範的引用路徑要求

## Task 2: 商品來源與 schema 驗證

Parallel: ✅

Depends:

- Task 1

### 目的

把「抓頁 → 截出原始商品 JSON → zod 驗證」做成單一來源介面，回傳原始 JSON 與驗證後的商品檢視，或分類後的錯誤。

### 檔案

- 新增：`src/source/productSchema.ts`（zod schema，只涵蓋系統依賴的欄位：`title_translations`、`available_start_time`、`max_order_quantity`、`price`、`schedule_publish_at`、`status`、`summary_translations` 或描述欄位、`variations[].key/quantity/fields_translations`；其餘欄位以 passthrough 保留）
- 新增：`src/source/shoplineSource.ts`（`fetchRawProduct(url)`：沿用 `fetchPage.ts` 的 Playwright 邏輯與 `parseProduct.ts` 的 `sliceJsonObject`；回傳 `{ raw: unknown }`，或拋出帶 `kind: "blocked" | "network"` 的錯誤）
- 新增：`src/source/parseRawProduct.ts`（`parseRawProduct(raw: unknown)` → `ProductView` 或 `schemaMismatch` 錯誤，含 zod issue 摘要）
- 新增：`src/domain/errors.ts`（`ObservationError`，`kind`：`blocked`、`schemaMismatch`、`network`、`notifyFailed`）
- 新增：`tests/fixtures/snapshots/`：以真實頁面擷取的完整商品 JSON（至少 1 份，約 22 KB），作為 T2、T3、T9 共用的 fixture
- 測試：`tests/source/parseRawProduct.test.ts`、`tests/source/extractProductJson.test.ts`

### 步驟

1. 從真實頁面擷取完整商品 JSON，存成 fixture（需要連網一次；若當下無法連網，可從 `tests/fixtures/product-page.html` 的結構擴充，並在 fixture README 註明來源）。
2. 先寫失敗測試：完整 fixture 解析成功；缺少 `variations`、`quantity` 為字串、`available_start_time` 非日期字串時回傳 `schemaMismatch`；site busy HTML 回傳 `blocked`。
3. 實作 schema 與解析函數。
4. 實作 `shoplineSource.ts`：HTTP 錯誤或逾時歸類為 `network`，找不到 `app.value('product'` 歸類為 `blocked`。

### 驗證

- 方法：`npm test`、`npm run typecheck`
- 預期：上述案例全部通過；`ProductView` 型別不含 `any`。

### Spec Coverage

- R9、R11（分類定義）、AC9（解析部分）

## Task 3: 正規化、事件比對與狀態推算（純函數）

Parallel: ✅

Depends:

- Task 1

### 目的

提供確定性的核心：快照 → content hash；兩個連續快照 → 事件；事件序列 → state。

### 檔案

- 新增：`src/domain/types.ts`（`ProductView`、`WatchEvent` 各型別、`ProjectedState`；每筆事件含 `schemaVersion`、`id`、`observedAt`、`fromHash`、`toHash`）
- 新增：`src/pipeline/normalize.ts`（`canonicalize(value, volatileFields)`、`computeContentHash()`；`VOLATILE_FIELDS` 常數，初始為空陣列）
- 新增：`src/pipeline/diffSnapshots.ts`（`diffSnapshots(previous, current, context)` → 事件；涵蓋 Spec 事件表全部 6 種；事件 id = SHA-256(observedAt, fromHash, toHash, type, 主體 key)，見 Spec 事件模型）
- 新增：`src/pipeline/projectState.ts`（`projectState(events)` → state）
- 測試：`tests/pipeline/normalize.test.ts`、`tests/pipeline/diffSnapshots.test.ts`、`tests/pipeline/projectState.test.ts`

### 步驟

1. 先寫失敗測試：
   - key 順序不同但內容相同時 hash 相同；易變欄位不同時 hash 相同；實質欄位不同時 hash 不同
   - 6 種事件各至少一個案例；數量 10→7 產生 `variantQuantityChanged`；同樣輸入兩次得到相同的事件 id
   - 描述欄位改變時，`productFieldChanged` 只帶描述的 hash，不帶全文
   - 對事件序列 fold 得到預期的 state；空序列得到空 state
2. 實作三個模組。
3. 舊的 `src/diffSnapshot.ts` 暫時保留，T13 再移除。

### 驗證

- 方法：`npm test`
- 預期：新增測試全部通過；這三個模組不 import `node:fs`、網路或時鐘。

### Spec Coverage

- R5（hash）、R6（事件格式）、R7、AC5（去重判斷）、AC6（事件欄位）

## Task 4: 資料存放層

Parallel: ✅

Depends:

- Task 1

### 目的

以可設定的 data 根目錄，提供 Spec 檔案配置的讀寫：依月分檔的 JSONL、gzip 快照、隔離區、state、insights。

### 檔案

- 新增：`src/store/dataStore.ts`（`createDataStore(rootDir)`，提供：`saveSnapshot(hash, raw)`（已存在就略過）、`readSnapshot(hash)`、`appendObservation()`、`appendEvents()`、`appendRun()`、`appendNotification()`、`appendCronProbe()`、`saveQuarantine()`、`readAll<Kind>()`（依月份檔名排序讀取）、`readState()`/`writeState()`、`writeInsights()`、`hasLegacyState()`）
- 新增：`src/store/jsonl.ts`（append 與逐行解析；壞掉的行要拋出含檔名與行號的錯誤）
- 新增：`src/domain/records.ts`（`ObservationRecord`、`RunRecord`、`NotificationRecord`、`CronProbeRecord` 型別）
- 測試：`tests/store/dataStore.test.ts`（使用 `os.tmpdir()` 下的暫存目錄）

### 步驟

1. 先寫失敗測試：快照寫入後可解壓還原、與原始 JSON 相同；同一個 hash 寫兩次只產生一個檔；JSONL 只追加；跨月資料寫到不同檔並依序讀回；有 `legacy/state.json` 時 `hasLegacyState()` 為 true。
2. 實作。月份與日期以 UTC 計算，並在 JSDoc 註明。

### 驗證

- 方法：`npm test`
- 預期：測試通過；不會寫到 `rootDir` 以外的路徑。

### Spec Coverage

- R5、R6、R10（存放）、AC5、AC6（只追加）

## Task 5: watch 管線 tracer bullet（單次觀測）

Parallel: ❌

Depends:

- Task 2
- Task 3
- Task 4

### 目的

新的 `watch` 指令端到端跑通：觀測 → 封存 → 事件 → state → 基本通知 → 紀錄；包含錯誤分類、連續失敗告警與通知冪等。此時尚未包含提醒、退避與加速。

### 檔案

- 新增：`src/cli/watch.ts`（入口；讀取 `DATA_DIR` 環境變數，預設 `./data`）
- 新增：`src/pipeline/runWatch.ts`（`runWatch(deps)`，deps 包含：來源、store、notifier、clock、`runId`、trigger；可測試的核心流程）
- 新增：`src/cli/resolveTrigger.ts`（由環境變數 `GITHUB_EVENT_NAME` 與 workflow input `TRIGGER` 決定 run 的觸發方式：`schedule` → `schedule`；`workflow_dispatch` 且 input 為 `external` → `external`，否則 `manual`；在 GitHub Actions 外執行時為 `manual`）
- 新增：`src/pipeline/rules.ts`（`planNotifications(input)` → 帶冪等鍵的訊息清單；此 task 只實作事件通知、`errorAlert`、`recovered`，以及有 legacy 狀態時不發 baseline 通知）
- 新增：`src/notify/telegram.ts`（從 `src/notify.ts` 搬移，支援 `disableNotification` 參數；失敗時拋出 `notifyFailed`）
- 修改：`package.json`（`start` 改為執行 `src/cli/watch.ts`）
- 測試：`tests/pipeline/runWatch.test.ts`（假來源、假 notifier、假時鐘、暫存 data 目錄）

### 步驟

1. 先寫失敗的整合測試：
   - 首次執行：寫入快照、`snapshotBaseline` 事件、observation、run（`success`），並發出開始監控通知
   - 有 legacy 狀態時的首次執行：不發 baseline 通知
   - 內容不變的第二次執行：不新增快照與事件，只追加 observation 與 run
   - 數量 0→3：產生事件並發出通知，寫入通知紀錄（冪等鍵 `event:<id>`）
   - notifier 失敗：事件已寫入、通知紀錄沒寫、run 標示 `notifyFailed`；下一次執行重送同一則通知，事件不重複（AC11）
   - 來源回傳 `blocked`、`network`、`schemaMismatch`：run 的錯誤類型正確；`schemaMismatch` 的原始 JSON 寫入 `quarantine/`（AC9）
   - 連續 3 次失敗只告警一次，恢復時通知一次（失敗次數由 run 紀錄推算）（AC10）
   - 測試 log 輸出中不出現 token 或 chat id（AC16）
   - `resolveTrigger`：三種事件與 input 組合對應正確（R10、R16）
2. 實作 `runWatch`、`rules.ts` 基本規則、`watch.ts`。
3. 舊的 `src/main.ts` 等檔案保留到 T13；workflow 仍使用舊入口，直到 T8。

### 驗證

- 方法：`npm test`、`npm run typecheck`；本機對真實頁面執行一次 `DATA_DIR=<暫存目錄>` 的 dry-run（不設 Telegram 環境變數）。
- 預期：測試通過；dry-run 產生快照、baseline 事件、observation、run 各一筆，console 印出開始監控訊息。

### Spec Coverage

- R5、R9、R10、R11、AC5、AC9、AC10、AC11、AC16、Migration（不重發 baseline）

## Task 5a: 追蹤開賣結束時間與商品標題（Spec v4）

Parallel: ❌

Depends:

- Task 5

### 目的

`available_end_time` 改變時產生 `saleEndChanged` 事件，標題改變時產生 `field: "title"` 的欄位變動事件，並發出靜音通知。

### 檔案

- 修改：`src/source/productSchema.ts`（新增 `available_end_time`，nullish ISO 時間）
- 修改：`src/domain/types.ts`（`ProductView.availableEndTime`；`TrackedFields.title`；新增 `saleEndChanged` 事件；baseline 加上 `availableEndTime`；`ProjectedState.availableEndTime`）
- 修改：`src/source/parseRawProduct.ts`、`src/pipeline/diffSnapshots.ts`（事件順序：開賣時間 → 開賣結束時間 → 欄位 → 新增 → 數量 → 移除；欄位順序以 `title` 為首）、`src/pipeline/projectState.ts`、`src/pipeline/messages.ts`、`src/pipeline/rules.ts`
- 測試：`tests/source/parseRawProduct.test.ts`、`tests/pipeline/diffSnapshots.test.ts`、`tests/pipeline/projectState.test.ts`、`tests/pipeline/rules.test.ts`

### 步驟

1. 先寫失敗測試：fixture 的 `available_end_time` 為 null；改成 `2026-12-08T22:00:00.000Z` 時產生 `saleEndChanged`；標題改成「【5盒組】草莓大福8入」時產生 `productFieldChanged`（`field: "title"`）；projection 反映兩者；訊息文字與靜音標記正確（本 task 先在 `planNotifications` 把這兩類標為靜音，其餘分級在 T6 完成）。
2. 實作。事件 `schemaVersion` 維持 1：目前尚未有正式資料寫入新格式（T8 才切換），不需要 migration。

### 驗證

- 方法：`npm test`、`npm run typecheck`；以 `DATA_DIR=<暫存目錄> npm run watch` 對真實頁面執行一次。
- 預期：測試通過；實測 baseline 事件含 `availableEndTime` 與新標題。

### Spec Coverage

- AC4a、R4（靜音部分）、事件模型 v4

## Task 6: 通知規則：開賣前提醒、有貨判斷、通知分級、壅塞

Parallel: ✅

Depends:

- Task 5

### 目的

完成 `rules.ts` 的全部產品規則。

### 檔案

- 修改：`src/pipeline/rules.ts`
- 新增：`src/pipeline/messages.ts`（訊息文字與台灣時間格式；取代 `src/formatMessage.ts` 的功能）
- 修改：`src/pipeline/runWatch.ts`（把 state 和現在時間傳給規則；壅塞狀態由本 sale window 內的 run 紀錄推算）
- 測試：`tests/pipeline/rules.test.ts`、`tests/pipeline/messages.test.ts`

### 步驟

1. 先寫失敗測試（以注入的現在時間）：
   - T−70 分鐘：沒有提醒；T−59：發出 `reminder:<T>:60`；已發過的不重發；T−14：發出 `reminder:<T>:15`；首次得知時已過 T：不補發（AC1）
   - 提醒內容含 T、倒數、本批取貨日與數量；開賣結束時間已設定時顯示開賣時段起訖（AC4a）
   - T 之前數量 0→5：不發有貨通知（事件仍存在）；T 之後 0→5：發出響鈴的有貨通知（AC3）
   - `saleScheduleChanged`、`productFieldChanged` 為靜音通知（AC4）
   - sale window 內第一次 `blocked`：響鈴的壅塞通知；同一 window 再次 `blocked`：不重發；恢復：靜音通知（AC12a）
   - 開賣時間在 window 中被改期：新時間的提醒獨立計算
2. 實作。提醒時間點（60、15 分鐘）與 sale window 邊界（前後 30 分鐘）以具名常數定義於 `src/pipeline/saleWindow.ts`，供 T7 共用。

### 驗證

- 方法：`npm test`
- 預期：上述案例通過；`rules.ts` 不 import store、notifier 或系統時鐘。

### Spec Coverage

- R1、R3、R4、R4a、AC1（邏輯）、AC3、AC4、AC12a（通知部分）

## Task 7: 開賣時段加速、退避與資料定期保存

Parallel: ❌

Depends:

- Task 6

### 目的

`watch` 在 sale window 內改成迴圈觀測，依退避規則決定間隔，並定期把資料 commit 到 data branch。

### 檔案

- 新增：`src/pipeline/pacing.ts`（`nextDelayMs(consecutiveFailures, mode)`：sale window 20→40→60 秒；平常 `network` 錯誤 10 秒後重試 1 次；常數具名）
- 修改：`src/pipeline/saleWindow.ts`（`isInSaleWindow(now, startTime)`、`saleWindowEnd()`）
- 修改：`src/pipeline/runWatch.ts`（迴圈：每次觀測的 trigger 標為 `salePoll`；同一個 Playwright browser 跨多次觀測重用；每隔 `PERSIST_INTERVAL_MS`（5 分鐘）與結束時呼叫注入的 `persist()`；job 總時長上限常數，避免超過 workflow timeout）
- 新增：`src/store/persistGit.ts`（`persist()`：在 data 目錄執行 `git add`、`commit`、`pull --rebase`、`push`，失敗時重試 1 次；使用 `execFile`，不使用 shell 字串）
- 修改：`src/source/shoplineSource.ts`（可重用的 browser session）
- 測試：`tests/pipeline/pacing.test.ts`、`tests/pipeline/runWatch.salePoll.test.ts`（假時鐘與假 sleep）

### 步驟

1. 先寫失敗測試：
   - 退避序列：連續失敗間隔 20、40、60、60 秒，成功後回到 20 秒；平常時段 `network` 錯誤在 10 秒後重試 1 次，`blocked` 不重試（AC12b）
   - 假時鐘從 T−30 跑到 T+30：產生連續 `salePoll` run，中位間隔 ≤ 30 秒；`persist()` 約每 5 分鐘被呼叫一次，結束時再呼叫一次（AC2 邏輯）
   - 不在 window 內：只觀測一次就結束
   - 迴圈中改期到 window 之外：結束迴圈
2. 實作 `pacing.ts`、迴圈與 `persistGit.ts`。
3. `persistGit.ts` 本身不做單元測試（只包 git 指令），在 T8 實測。

### 驗證

- 方法：`npm test`
- 預期：上述案例通過；測試中不呼叫真的 git 或網路。

### Spec Coverage

- R2、R4a（觸發時機）、R11a、AC2（邏輯）、AC12b

## Task 8: Workflow 改版與資料遷移到 data branch

Parallel: ❌

Depends:

- Task 7

### 目的

正式切換到新管線：資料改存 `data` branch；改由 cron-job.org 每 15 分鐘外部觸發，GitHub 原生排程降為備援；`main` 不再收到資料 commit。

### 檔案

- 修改：`.github/workflows/watch.yml`
  - `workflow_dispatch` 新增 input `trigger`（`type: choice`，選項 `manual`、`external`，預設 `manual`），以環境變數 `TRIGGER` 傳給 `watch`
  - 原生 `schedule` 備援改為 `9,24,39,54 * * * *`（與外部排程的第 2、17、32、47 分錯開）
  - 第二次 checkout：`data` branch 到 `./data`
  - `npm start` 改為執行新的 `watch`，`timeout-minutes` 依 T7 的 job 上限設定
  - 結束後執行 `insights`（T10 完成前此步驟先略過）
  - 移除原本 commit 到 `main` 的步驟
- 新增：`scripts/migrate-to-data-branch.md`（遷移步驟說明：建立 orphan `data` branch、把現有 `data/state.json`、`data/history.csv` 放進 `legacy/`）
- 移除：`main` 上的 `data/` 目錄
- 修改：`.gitignore`（忽略本機的 `data/`，避免誤 commit 到 `main`）
- 新增：`docs/setup/external-trigger.md`（使用者操作手冊，不含任何 token）：
  - 建立 fine-grained token：Resource owner 選自己、Repository access 只選 `strawberry-watch`、Repository permissions 只開 **Actions: Read and write**、設定到期日（建議 90 天）
  - cron-job.org 建立 job：URL `https://api.github.com/repos/Ken-ChangCK/strawberry-watch/actions/workflows/watch.yml/dispatches`、方法 POST、排程每小時第 2、17、32、47 分、headers `Accept: application/vnd.github+json`、`Authorization: Bearer <token>`、`X-GitHub-Api-Version: 2022-11-28`、body `{"ref":"main","inputs":{"trigger":"external"}}`；成功回應為 HTTP 204
  - 開啟 cron-job.org 的失敗通知 Email
  - token 到期前更新、外洩時的撤銷步驟

### 步驟

1. 取得使用者授權後，建立 `data` branch 並搬移 legacy 資料，推上遠端。
2. 修改 workflow，從 `main` 移除 `data/`，撰寫外部觸發操作手冊；取得授權後 push。
3. 以 `workflow_dispatch`（`trigger=manual`）觸發一次，檢查結果。
4. 使用者依操作手冊建立 token 與 cron-job.org job；在 cron-job.org 執行一次測試，確認回應 204，且 Actions 出現 `trigger=external` 的 run。

### 驗證

- 方法：`workflow_dispatch` 實測；檢查遠端 branch 內容。
- 預期：
  - `data` branch 出現 `legacy/`、一份快照、`snapshotBaseline` 事件、observation 與 run 各一筆
  - **不會**收到開始監控通知（因為有 legacy 狀態）
  - `main` 沒有新的資料 commit（AC15）
  - 之後 run 紀錄中 `external` 觸發落在每小時第 2、17、32、47 分附近，相鄰間隔約 900 秒（AC12c）；原生 `schedule` 若有觸發，記為 `schedule`
  - token 不出現在 repo、Secrets、data branch 與 Actions log（AC12e）

### Spec Coverage

- R0、R16、AC12c、AC12e、AC15、Migration

## Task 9: Replay 指令與黃金測試

Parallel: ✅

Depends:

- Task 3
- Task 4

### 目的

只用快照與 observation 時間軸，重建事件與 state，並和已存的資料比對。

### 檔案

- 新增：`src/pipeline/replay.ts`（`replay(store)` → 重建的事件與 state；`compareEvents(stored, rebuilt)` → 差異清單）
- 新增：`src/cli/replay.ts`（輸出 `[i/N]` 進度；`--check`：有差異時 exit 1；`--write`：覆寫 `state.json`）
- 修改：`package.json`（新增 `replay` script）
- 新增：`tests/fixtures/replay/`（由真實快照衍生的 3～5 個快照序列，涵蓋開賣時間改變、數量變化、新增與移除取貨日，以及預期的事件檔）
- 測試：`tests/pipeline/replay.test.ts`

### 步驟

1. 先寫失敗測試：
   - 黃金測試：對 fixture 序列 replay，產生的事件與預期檔逐筆相同（id 與內容）（AC8、AC13）
   - 刪除 `state.json` 後 replay `--write`，結果和原本相同（AC7）
   - 竄改一筆已存事件：`compareEvents` 回報差異
2. 實作。

### 驗證

- 方法：`npm test`；本機對 T5 dry-run 產生的暫存 data 目錄執行 `replay --check`。
- 預期：測試通過；`--check` 回報 0 筆差異並輸出完成狀態。

### Spec Coverage

- R7、R8、AC7、AC8、AC13（黃金測試）

## Task 10: 洞察產生器

Parallel: ✅

Depends:

- Task 3
- Task 4

### 目的

由事件、run、cron-probe 紀錄重算出 `insights.json`。

### 檔案

- 新增：`src/pipeline/insights.ts`（純函數 `buildInsights({ events, runs, cronProbes })`）
- 新增：`src/pipeline/cronDelay.ts`（`resolveScheduledAt(cronExpression, startedAt)`、`computeDelay()`；支援 Spec 的 `7,37 * * * *` 形式；超過 30 分鐘的視為無法歸屬）
- 新增：`src/cli/insights.ts`（讀取 store 後寫入 `insights.json`；輸出進度）
- 修改：`package.json`（新增 `insights` script）
- 測試：`tests/pipeline/insights.test.ts`、`tests/pipeline/cronDelay.test.ts`

### 步驟

1. 先寫失敗測試：
   - 開賣規律：歷次開賣時間與結束時間、台灣時間的星期與時刻、相鄰兩批的間隔
   - 一批開賣：開賣時間、開賣結束時間、釋出的取貨日與數量、第一個與最後一個售完的觀測時間，附解析度（前後兩次觀測的間隔）
   - 各取貨日的數量曲線（時間、數量）
   - 退單釋出：次數、有貨到售完的時間
   - 壅塞：sale window 內第一次與最後一次 `blocked`、總時長
   - 系統：成功率、錯誤分布、依觸發方式分開的間隔 p50/p90/p99：`external` 間隔與推估跳過次數（間隔 ≥ 1800 秒才計）；原生 `schedule` 的第一次觸發時間、實際次數相對理論次數的比例（從未觸發時為 0）
   - cron 延遲：12:07 排程於 12:09:30 開始 → 延遲 150 秒；12:07 排程於 12:40 開始 → 無法歸屬；p50/p90/p99（AC12d 計算部分）
2. 實作。

### 驗證

- 方法：`npm test`
- 預期：上述案例通過；`insights.json` 的欄位與 AC12 列出的內容一一對應。

### Spec Coverage

- R12、R15（計算）、AC12、AC12a（洞察部分）、AC12d（計算部分）

## Task 11: cron 延遲實驗 workflow

Parallel: ❌

Depends:

- Task 8
- Task 10

### 目的

獨立的稀疏排程，把每次觸發的時間寫入 data branch。

### 檔案

- 新增：`.github/workflows/cron-probe.yml`（cron `7,37 * * * *`；checkout `data` branch；不安裝 Playwright；寫入一筆紀錄後 commit 並 push）
- 新增：`src/cli/cronProbe.ts`（讀取 `github.event.schedule` 與實際開始時間，透過 store 寫入 `cron-probe/YYYY-MM.jsonl`）
- 修改：`package.json`（新增 `cron-probe` script）
- 修改：`.github/workflows/watch.yml`（啟用 T8 預留的 `insights` 步驟）

### 步驟

1. 實作 CLI 與 workflow。
2. 取得授權後 push；以 `workflow_dispatch` 確認能寫入；再觀察自動排程。

### 驗證

- 方法：Actions 實測。
- 預期：每次觸發新增一筆紀錄（排程時刻、實際開始時間、延遲秒數），不存取店家網站；`insights.json` 出現延遲分布（AC12d）。

### Spec Coverage

- R15、AC12d

## Task 12: ADR 與文件

Parallel: ✅

Depends:

- None（README 的更新部分依賴 Task 8）

### 目的

記錄 Spec R14 要求的 5 項決策，並更新 README。

### 檔案

- 新增：`docs/adr/0001-runtime-and-trigger.md`（GitHub Actions 加外部排程 vs 原生 cron vs 自架；附 12 小時 0 次觸發的實測證據與 token 權限設定方式，不含 token）
- 新增：`docs/adr/0002-source-embedded-json.md`
- 新增：`docs/adr/0003-git-scraping-data-branch.md`
- 新增：`docs/adr/0004-snapshot-event-log.md`
- 新增：`docs/adr/0005-no-auto-checkout-and-load-limits.md`
- 修改：`README.md`（架構圖、資料目錄說明、`replay`、`insights` 指令、ADR 連結）

### 步驟

1. 每份 ADR 包含：狀態、背景、決策、替代方案、後果。內容取自 Spec 的「評估過的替代方案」與設計理由。
2. T8 完成後更新 README。

### 驗證

- 方法：人工檢查。
- 預期：5 份 ADR 都有四個必要段落；README 的指令與實際 `package.json` scripts 一致。

### Spec Coverage

- R14、AC14

## Task 13: 整合驗證與清理

Parallel: ❌

Depends:

- Task 11
- Task 12

### 目的

移除舊模組，對照完整 Spec 驗收。

### 檔案

- 移除：`src/main.ts`、`src/fetchPage.ts`、`src/parseProduct.ts`（`sliceJsonObject` 已搬到 T2 的模組）、`src/diffSnapshot.ts`、`src/formatMessage.ts`、`src/store.ts`、`src/notify.ts`、`src/types.ts`
- 移除：`tests/diffSnapshot.test.ts`、`tests/parseProduct.test.ts`（行為已由新測試涵蓋；移除前確認對應案例都有新測試）
- 視需要修改：`tests/fixtures/product-page.html` 的引用位置

### 步驟

1. 確認沒有任何檔案 import 舊模組，然後移除。
2. 執行完整的整合驗證（見下節）。

### 驗證

- 方法：見「整合驗證」。
- 預期：全部通過，或在報告中列出等待下一批開賣才能驗證的項目。

### Spec Coverage

- AC16、整體驗收

## 整合驗證

1. 本機：`npm run typecheck`、`npm run test:coverage`（新模組覆蓋率 ≥ 85%）。
2. CI：`ci` workflow 在 `main` 上成功（AC13）。
3. 遠端資料：對 `data` branch 執行 `replay --check`，0 筆差異（AC8）；刪除 state 後 `replay --write` 結果相同（AC7）。
4. 觸發：`external` run 間隔中位數在 840–960 秒之間（AC12c）；原生 `schedule` 與 `cron-probe` 的觸發如實記錄，從未觸發時記為 0 並列入報告（AC12d）。
5. Token：搜尋 repo、data branch、Actions log，不出現 cron-job.org 使用的 token；在 GitHub 確認該 token 只限本 repo、只有 Actions 權限、有到期日（AC12e）。
6. 資料與 log 檢查：搜尋 data branch 的全部檔案和最近的 Actions log，不出現 token 或 chat id（AC16）；`main` 沒有資料 commit（AC15）。
7. **等待下一批開賣才能完成**：AC1（提醒實際送達）、AC2（實際的 `salePoll` 間隔）、AC3（有貨通知）、AC12a（壅塞通知）。開賣後檢查 run 紀錄、通知紀錄、`insights.json`，並在驗收報告中記錄結果。

## 風險與停止條件

| 情況 | 處理 |
|---|---|
| cron-job.org 呼叫回應非 204（401、403、404） | 停止 T8 第 4 步：依回應檢查 token 權限、repo 選擇、workflow 檔名或 `ref`；不放寬 token 權限範圍 |
| 原生 `schedule` 與外部觸發同時產生大量重疊 run | 不阻擋（concurrency 串行、hash 去重）；若造成 sale window 迴圈被延後，停止並回到 Spec 討論是否移除原生備援 |
| 擷取 fixture 時被 Shopline 擋下 | T2 改用既有 HTML fixture 擴充，在 fixture README 註明；不繞過防護 |
| 觀測發現原始 JSON 每次都不同（易變欄位） | 不阻擋：在 `VOLATILE_FIELDS` 加入欄位並記錄於 ADR 0004；若需要排除的欄位會影響事件，停止並回到 Spec |
| sale window 的 job 時長超過 workflow timeout | 以常數縮短 window 或拉長 timeout；若必須改變 Spec 的 window 參數，先徵求同意 |
| data branch push 衝突反覆失敗 | 讓該次 job 失敗並告警；不使用 force push |
| 覆蓋率未達 85% | 補測試；不降低 threshold |
| 依賴未獲批准 | T1 停止；zod 是 Spec 的設計前提，未批准時回到 Spec |

## 延後工作

- GitHub Pages 儀表板、文章（另開 Spec）
- Telegram 頻道分享
- 依開賣規律加固定時段排程備援（Spec 未決問題 4）
- 外部排程改為 Cloudflare Workers（排程即程式碼），視需求再評估
