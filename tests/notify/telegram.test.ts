import { describe, expect, it, vi } from "vitest";
import { isObservationError } from "src/domain/errors.js";
import { createConsoleNotifier, createTelegramNotifier } from "src/notify/telegram.js";

const TOKEN = "123456:SECRET-TOKEN";
const CHAT_ID = "987654321";

describe("createTelegramNotifier", () => {
  it("以 POST 發送，帶入 chat id 與靜音設定", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    await createTelegramNotifier({ token: TOKEN, chatId: CHAT_ID, fetchImpl }).send({ text: "hi", silent: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(JSON.parse(init.body as string)).toMatchObject({ chat_id: CHAT_ID, text: "hi", disable_notification: true });
  });

  it("HTTP 失敗時拋出 notifyFailed，訊息含狀態與 description，不含 token 或 chat id", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ ok: false, description: "Not Found" }, { status: 404 }));
    const error = await createTelegramNotifier({ token: TOKEN, chatId: CHAT_ID, fetchImpl })
      .send({ text: "hi", silent: false })
      .catch((caught: unknown) => caught);
    expect(isObservationError(error, "notifyFailed")).toBe(true);
    expect((error as Error).message).toBe("Telegram 發送失敗：HTTP 404 Not Found");
  });

  it("連線錯誤即使訊息含網址，也不外洩 token", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError(`fetch failed: https://api.telegram.org/bot${TOKEN}/sendMessage`);
    });
    const error = (await createTelegramNotifier({ token: TOKEN, chatId: CHAT_ID, fetchImpl })
      .send({ text: "hi", silent: false })
      .catch((caught: unknown) => caught)) as Error;
    expect(isObservationError(error, "notifyFailed")).toBe(true);
    expect(error.message).not.toContain(TOKEN);
    expect(String(error.cause ?? "")).not.toContain(TOKEN);
  });
});

describe("createConsoleNotifier", () => {
  it("印出訊息並標示靜音", async () => {
    const lines: string[] = [];
    await createConsoleNotifier((line) => lines.push(line)).send({ text: "hi", silent: true });
    expect(lines).toEqual(["[dry-run 通知（靜音）]\nhi"]);
  });
});
