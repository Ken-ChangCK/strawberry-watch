import { describe, expect, it } from "vitest";
import { normalRetryDelayMs, saleDelayMs } from "src/pipeline/pacing.js";

describe("pacing", () => {
  it("開賣時段：連續失敗間隔 20、40、60、60 秒，成功（0 次失敗）回到 20 秒（AC12b）", () => {
    expect([0, 1, 2, 3, 4].map(saleDelayMs)).toEqual([20_000, 40_000, 60_000, 60_000, 60_000]);
  });

  it("平常時段：只有 network 錯誤在 10 秒後重試", () => {
    expect(normalRetryDelayMs("network")).toBe(10_000);
    expect(normalRetryDelayMs("blocked")).toBeNull();
    expect(normalRetryDelayMs("schemaMismatch")).toBeNull();
    expect(normalRetryDelayMs("notifyFailed")).toBeNull();
    expect(normalRetryDelayMs(null)).toBeNull();
  });
});
