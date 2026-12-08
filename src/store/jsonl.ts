import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

/** 把紀錄以 JSON Lines 追加到檔案結尾（必要時建立目錄）；空陣列不做任何事 */
export async function appendJsonl(filePath: string, records: readonly unknown[]): Promise<void> {
  if (records.length === 0) return;
  await mkdir(path.dirname(filePath), { recursive: true });
  await appendFile(filePath, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
}

/**
 * 逐行解析 JSON Lines；檔案不存在時回傳空陣列。
 * 本系統自己寫入的資料不再做欄位驗證；壞掉的行拋出含檔名與行號的錯誤。
 */
export async function readJsonl<T>(filePath: string): Promise<T[]> {
  if (!existsSync(filePath)) return [];
  const lines = (await readFile(filePath, "utf8")).split("\n");
  const records: T[] = [];
  lines.forEach((line, index) => {
    if (line.trim() === "") return;
    try {
      records.push(JSON.parse(line) as T);
    } catch (error) {
      throw new Error(`${filePath}:${index + 1} 無法解析：${(error as Error).message}`, { cause: error });
    }
  });
  return records;
}
