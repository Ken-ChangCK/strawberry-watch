import { describe, expect, it } from "vitest";
import { formatCongestion, formatCongestionRecovered, formatReminder, formatTaipeiTime } from "src/pipeline/messages.js";

describe("messages", () => {
  it("formatTaipeiTime 轉成台灣時間；null 顯示未設定", () => {
    expect(formatTaipeiTime("2026-12-07T10:00:00.000Z")).toBe("12/7（一）18:00");
    expect(formatTaipeiTime(null)).toBe("未設定");
  });

  it("formatReminder 列出倒數、開賣時間與各取貨日數量", () => {
    const text = formatReminder({
      startTime: "2026-12-09T10:00:00.000Z",
      endTime: null,
      minutesLeft: 15,
      variants: [
        { name: "12/20 / 5", quantity: 3 },
        { name: "12/21 / 5", quantity: 0 },
      ],
    });
    expect(text).toBe(
      ["⏰ 開賣倒數 15 分鐘", "開賣時間：12/9（三）18:00", "本批取貨日：2 個，有貨 1 個", "- 12/20 / 5：3", "- 12/21 / 5：0"].join("\n"),
    );
  });

  it("壅塞與恢復文字", () => {
    expect(formatCongestion()).toBe("🚧 網站壅塞中，請手動刷新");
    expect(formatCongestionRecovered()).toBe("✅ 網站恢復回應");
  });
});
