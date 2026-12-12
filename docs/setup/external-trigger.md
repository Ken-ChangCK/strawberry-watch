# 外部排程觸發設定（cron-job.org）

GitHub 原生排程實測經常延遲或長時間不觸發（Spec v3），所以改由 [cron-job.org](https://cron-job.org) 每 15 分鐘呼叫 GitHub API 的 `workflow_dispatch` 觸發 `watch` workflow。workflow 內的原生排程只當備援。

> 本文件不含任何 token。token 只存在 cron-job.org 的 job 設定裡，**不要**放進 repo、GitHub Secrets、data branch 或任何 log。

## 1. 建立 fine-grained personal access token

GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token：

| 欄位                   | 設定                                                        |
| ---------------------- | ----------------------------------------------------------- |
| Token name             | `strawberry-watch cron-job.org`                             |
| Expiration             | 90 天（到期前依第 4 節更新）                                 |
| Resource owner         | 自己的帳號                                                   |
| Repository access      | **Only select repositories** → 只選 `strawberry-watch`      |
| Repository permissions | 只開 **Actions: Read and write**（Metadata: Read 會自動帶入） |

其餘權限全部維持 No access。產生後先複製 token，下一步貼到 cron-job.org。

## 2. 在 cron-job.org 建立 job

Create cronjob：

**Common**

- Title：`strawberry-watch`
- URL：`https://api.github.com/repos/Ken-ChangCK/strawberry-watch/actions/workflows/watch.yml/dispatches`
- Execution schedule：Custom → 每小時第 **2、17、32、47** 分（所有小時、所有日期）
- 時區不影響（每小時的固定分鐘）

**Advanced**

- Request method：`POST`
- Headers：

  | Key                    | Value                         |
  | ---------------------- | ----------------------------- |
  | `Accept`               | `application/vnd.github+json` |
  | `Authorization`        | `Bearer <剛才的 token>`        |
  | `X-GitHub-Api-Version` | `2022-11-28`                  |

- Request body：

  ```json
  { "ref": "main", "inputs": { "trigger": "external" } }
  ```

- 成功判定：HTTP **204**（GitHub 不回傳內容）

**Notifications**

- 開啟 job 失敗時寄 Email（例如 token 過期時會變成 401）

## 3. 測試

1. 在 cron-job.org 的 job 頁面按 **Test run**，回應應為 `204 No Content`
2. 到 repo 的 Actions → `watch`，應出現一個新的 run（由 `workflow_dispatch` 觸發）
3. run 完成後，`data` branch 的 `runs/<年>/<月>.jsonl` 最後一筆 `trigger` 應為 `external`

常見錯誤：

| 回應  | 原因                                                         |
| ----- | ------------------------------------------------------------ |
| `401` | token 錯誤或已過期                                           |
| `403` | token 沒有 Actions: Read and write，或沒選到這個 repo          |
| `404` | URL 打錯，或 token 看不到這個 repo                            |
| `422` | body 格式錯誤，或 `inputs.trigger` 不是 `manual`／`external`  |

## 4. token 到期更新

1. 依第 1 節重新產生一組 token（或在原 token 頁面按 Regenerate）
2. 到 cron-job.org 更新 `Authorization` header
3. 執行一次 Test run 確認 204
4. 刪除舊 token（若不是用 Regenerate）

## 5. token 外洩時

1. 立刻到 GitHub → Fine-grained tokens 把該 token **Delete**（立即失效）
2. 依第 1、2 節建立新 token 並更新 cron-job.org
3. 該 token 只有本 repo 的 Actions 權限：能觸發、取消、重跑或刪除 workflow run 與 log，無法修改程式碼、無法讀取 Secrets；檢查 Actions 是否有異常的 run，必要時暫時 Disable workflow
