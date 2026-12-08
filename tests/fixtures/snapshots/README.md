# 商品快照 fixture

| 檔案 | 來源 | 擷取時間 | 狀態 |
|---|---|---|---|
| `strawberry-dafu-2026-12-08.json` | https://www.wagashi.com.tw/products/strawberry-dafu 頁面內嵌的 `app.value('product', ...)`，以 `fetchRawProduct()` 擷取後 `JSON.stringify(raw, null, 2)` | 2026-12-08 01:08 UTC | 開賣時間 2026-12-07 18:00（台灣），12 個取貨日（12/9–12/20）全部售完 |

- 內容為公開商品頁資料，不含個人資料。
- 與 2026-12-07 12:26 UTC 擷取的同商品 JSON 比對，所有欄位值相同（Spec 未決問題 1 的第一筆證據：未發現易變欄位）。
- 測試需要的異常資料（缺欄位、型別錯誤）請在測試內以此檔為基礎修改，不要另存變形檔。
