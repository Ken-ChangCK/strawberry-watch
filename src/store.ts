import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { WatchEvent, WatchState } from "src/types.js";

/** 資料夾位置（會 commit 回 repo） */
const DATA_DIR = path.resolve(import.meta.dirname, "..", "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const HISTORY_FILE = path.join(DATA_DIR, "history.csv");
const HISTORY_HEADER = "time,event,variant,quantity,detail\n";

const INITIAL_STATE: WatchState = { snapshot: null, consecutiveErrors: 0, errorAlerted: false };

export async function loadState(): Promise<WatchState> {
  if (!existsSync(STATE_FILE)) return { ...INITIAL_STATE };
  return JSON.parse(await readFile(STATE_FILE, "utf8")) as WatchState;
}

export async function saveState(state: WatchState): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

/** CSV 欄位跳脫 */
function toCsvField(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** 把事件轉成 history.csv 的一列 */
export function toHistoryRow(time: string, event: WatchEvent): string {
  let variant = "";
  let quantity: string | number = "";
  let detail = "";
  switch (event.type) {
    case "baseline":
      detail = `start=${event.snapshot.availableStartTime ?? ""};variants=${event.snapshot.variants.length}`;
      break;
    case "saleScheduleChanged":
      detail = `${event.from ?? ""}->${event.to ?? ""}`;
      break;
    case "restocked":
      detail = `from=${event.from}`;
    // falls through
    case "newVariant":
    case "soldOut":
    case "variantRemoved":
      variant = event.variant.name;
      quantity = event.variant.quantity;
      break;
  }
  return `${[time, event.type, variant, quantity, detail].map(toCsvField).join(",")}\n`;
}

/** 追加紀錄；也用來記錄異常與恢復 */
export async function appendHistory(rows: string[]): Promise<void> {
  if (rows.length === 0) return;
  await mkdir(DATA_DIR, { recursive: true });
  if (!existsSync(HISTORY_FILE)) await writeFile(HISTORY_FILE, HISTORY_HEADER);
  await appendFile(HISTORY_FILE, rows.join(""));
}

/** 以 CSV 欄位格式產生任意事件列（異常、恢復） */
export function toRawHistoryRow(time: string, eventType: string, detail: string): string {
  return `${[time, eventType, "", "", detail].map(toCsvField).join(",")}\n`;
}
