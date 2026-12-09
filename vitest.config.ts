import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Vitest 不會讀 tsconfig 的 paths：把 `src/<path>.js`、`tests/<path>.js` 對應到 `.ts`
    alias: [
      {
        find: /^(src|tests)\/(.*)\.js$/,
        replacement: fileURLToPath(new URL("./$1/$2.ts", import.meta.url)),
      },
    ],
  },
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // CLI 入口與 Playwright 抓取需要真實環境，以整合實測驗證，不計入單元覆蓋率
      exclude: [
        "src/cli/**",
        "src/main.ts",
        "src/fetchPage.ts",
        "src/source/shoplineSource.ts",
        // 只包 git 指令，在 T8 以實際 workflow 驗證
        "src/store/persistGit.ts",
      ],
      reporter: ["text", "json-summary"],
      // TODO: 目標為新模組 85%（JS/TS 規範對新依賴的要求）。目前只報告不擋，
      // 待 T13 移除舊模組後加上 thresholds 讓 CI 強制檢查
    },
  },
});
