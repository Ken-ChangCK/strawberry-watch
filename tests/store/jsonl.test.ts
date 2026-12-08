import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appendJsonl, readJsonl } from "src/store/jsonl.js";

function tempFile(name: string): string {
  return path.join(mkdtempSync(path.join(tmpdir(), "sw-jsonl-")), "nested", name);
}

describe("jsonl", () => {
  it("建立目錄並逐行追加，讀回順序相同", async () => {
    const file = tempFile("a.jsonl");
    await appendJsonl(file, [{ n: 1 }]);
    await appendJsonl(file, [{ n: 2 }, { n: 3 }]);
    expect(await readJsonl(file)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect(readFileSync(file, "utf8")).toBe('{"n":1}\n{"n":2}\n{"n":3}\n');
  });

  it("空陣列不建立檔案；不存在的檔案讀回空陣列", async () => {
    const file = tempFile("b.jsonl");
    await appendJsonl(file, []);
    expect(await readJsonl(file)).toEqual([]);
  });

  it("壞掉的行拋出含檔名與行號的錯誤", async () => {
    const file = tempFile("c.jsonl");
    await appendJsonl(file, [{ n: 1 }]);
    writeFileSync(file, '{"n":1}\n{broken\n', { flag: "w" });
    await expect(readJsonl(file)).rejects.toThrow(/c\.jsonl:2/);
  });
});
