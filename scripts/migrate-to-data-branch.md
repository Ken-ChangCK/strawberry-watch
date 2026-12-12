# 遷移到 data branch

把觀測資料從 `main` 的 `data/` 搬到獨立的 orphan branch `data`，之後 `main` 只放程式碼。只需執行一次（Plan Task 8）。

## 前置

- 先拉最新的 `main`：舊 workflow 會持續把 `data/state.json`、`data/history.csv` commit 到 `main`，遷移要用最新版本。
- 遷移完成、新 workflow 推上 `main` 之前，舊 workflow 仍可能再 commit 一次；推送時若遇到 `data/` 的衝突，以「刪除」解決即可（資料已在 `legacy/`，最新一筆差異可忽略）。

## 步驟

```bash
git switch main
git pull --rebase origin main

# 1. 在獨立 worktree 建立沒有歷史的 data branch
git worktree add --detach ../strawberry-watch-data
cd ../strawberry-watch-data
git switch --orphan data

# 2. 放入舊版資料（新管線看到 legacy/state.json 就不會重發「開始監控」）
mkdir legacy
git -C ../strawberry-watch show main:data/state.json > legacy/state.json
git -C ../strawberry-watch show main:data/history.csv > legacy/history.csv
git add legacy
git commit -m "chore(data): migrate legacy state and history"
git push -u origin data

# 3. 回到 main：移除 data/（.gitignore 已忽略本機 data/），連同新 workflow 一起推上
cd ../strawberry-watch
git worktree remove ../strawberry-watch-data
git rm -r --cached data
git commit -m "ci(watch): ..."
git push origin main
```

## 檢查

- `data` branch 只有 `legacy/state.json`、`legacy/history.csv`
- 手動觸發一次 workflow（`trigger=manual`）後，`data` branch 新增快照、`snapshotBaseline` 事件、observation 與 run 各一筆，且**沒有**收到「開始監控」通知
- `main` 不再出現 `chore(data)` commit
