import { readFileSync } from "node:fs";
import path from "node:path";
import type { ProductView } from "src/domain/types.js";
import { parseRawProduct } from "src/source/parseRawProduct.js";

const SNAPSHOT_FILE = path.join(import.meta.dirname, "..", "fixtures", "snapshots", "strawberry-dafu-2026-12-08.json");

/** 真實快照的一份新副本，可自由修改 */
export function loadRawSnapshot(): Record<string, unknown> {
  return JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")) as Record<string, unknown>;
}

/** 真實快照轉成的 ProductView，可自由修改 */
export function loadProductView(): ProductView {
  return parseRawProduct(loadRawSnapshot());
}
