import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type {
  CronProbeRecord,
  NotificationRecord,
  ObservationRecord,
  QuarantineEntry,
  RunRecord,
} from "src/domain/records.js";
import type { ProjectedState, WatchEvent } from "src/domain/types.js";
import { appendJsonl, readJsonl } from "src/store/jsonl.js";

/** 快照 hash 必須是 SHA-256 hex，同時防止組出 data 目錄以外的路徑 */
const CONTENT_HASH_PATTERN = /^[0-9a-f]{64}$/;

/** 依月分檔的 JSONL 紀錄種類與其目錄 */
const RECORD_DIRS = {
  observations: "observations",
  events: "events",
  runs: "runs",
  notifications: "notifications",
  cronProbes: "cron-probe",
} as const;

type RecordKind = keyof typeof RECORD_DIRS;

/**
 * data 目錄的讀寫介面。檔案配置（Spec「資料存放」）：
 * - `snapshots/YYYY/MM/<hash>.json.gz`：原始商品 JSON
 * - `observations|events|runs|notifications|cron-probe/YYYY-MM.jsonl`：只追加的紀錄
 * - `quarantine/YYYY/MM/<observedAt>.json.gz`：格式不符的原始資料
 * - `state.json`、`insights.json`：衍生資料
 * - `legacy/`：舊版資料
 *
 * 月份一律以 UTC 計算。
 */
export interface DataStore {
  /** 封存快照；該月份已有同 hash 檔案時略過並回傳 false */
  saveSnapshot(hash: string, raw: unknown, observedAt: string): Promise<boolean>;
  /** 依 hash 讀取快照（搜尋所有月份，新的優先）；找不到回傳 null */
  readSnapshot(hash: string): Promise<unknown | null>;
  appendObservations(records: readonly ObservationRecord[]): Promise<void>;
  appendEvents(events: readonly WatchEvent[]): Promise<void>;
  appendRuns(records: readonly RunRecord[]): Promise<void>;
  appendNotifications(records: readonly NotificationRecord[]): Promise<void>;
  appendCronProbes(records: readonly CronProbeRecord[]): Promise<void>;
  readObservations(): Promise<ObservationRecord[]>;
  readEvents(): Promise<WatchEvent[]>;
  readRuns(): Promise<RunRecord[]>;
  readNotifications(): Promise<NotificationRecord[]>;
  readCronProbes(): Promise<CronProbeRecord[]>;
  saveQuarantine(entry: QuarantineEntry): Promise<void>;
  /** 讀取隔離檔；`relativePath` 為相對於 data 根目錄的路徑 */
  readQuarantine(relativePath: string): Promise<QuarantineEntry>;
  readState(): Promise<ProjectedState | null>;
  writeState(state: ProjectedState): Promise<void>;
  writeInsights(insights: unknown): Promise<void>;
  hasLegacyState(): Promise<boolean>;
}

/** 建立指定根目錄的 data store */
export function createDataStore(rootDir: string): DataStore {
  const resolve = (...segments: string[]) => path.join(rootDir, ...segments);

  async function appendByMonth<T>(kind: RecordKind, records: readonly T[], timeOf: (record: T) => string): Promise<void> {
    const byMonth = new Map<string, T[]>();
    for (const record of records) {
      const month = toMonthKey(timeOf(record));
      byMonth.set(month, [...(byMonth.get(month) ?? []), record]);
    }
    for (const [month, monthRecords] of byMonth) {
      await appendJsonl(resolve(RECORD_DIRS[kind], `${month}.jsonl`), monthRecords);
    }
  }

  async function readAllMonths<T>(kind: RecordKind): Promise<T[]> {
    const dir = resolve(RECORD_DIRS[kind]);
    if (!existsSync(dir)) return [];
    const files = (await readdir(dir)).filter((name) => name.endsWith(".jsonl")).sort();
    const records: T[] = [];
    for (const file of files) records.push(...(await readJsonl<T>(path.join(dir, file))));
    return records;
  }

  async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
    await mkdir(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`);
    await rename(tempPath, filePath);
  }

  return {
    async saveSnapshot(hash, raw, observedAt) {
      assertContentHash(hash);
      const [year, month] = toMonthKey(observedAt).split("-");
      const filePath = resolve("snapshots", year, month, `${hash}.json.gz`);
      if (existsSync(filePath)) return false;
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, gzipSync(JSON.stringify(raw)));
      return true;
    },

    async readSnapshot(hash) {
      assertContentHash(hash);
      const snapshotsDir = resolve("snapshots");
      if (!existsSync(snapshotsDir)) return null;
      const years = (await readdir(snapshotsDir)).sort().reverse();
      for (const year of years) {
        const months = (await readdir(path.join(snapshotsDir, year))).sort().reverse();
        for (const month of months) {
          const filePath = path.join(snapshotsDir, year, month, `${hash}.json.gz`);
          if (existsSync(filePath)) return JSON.parse(gunzipSync(await readFile(filePath)).toString("utf8")) as unknown;
        }
      }
      return null;
    },

    appendObservations: (records) => appendByMonth("observations", records, (record) => record.observedAt),
    appendEvents: (events) => appendByMonth("events", events, (event) => event.observedAt),
    appendRuns: (records) => appendByMonth("runs", records, (record) => record.startedAt),
    appendNotifications: (records) => appendByMonth("notifications", records, (record) => record.sentAt),
    appendCronProbes: (records) => appendByMonth("cronProbes", records, (record) => record.startedAt),
    readObservations: () => readAllMonths<ObservationRecord>("observations"),
    readEvents: () => readAllMonths<WatchEvent>("events"),
    readRuns: () => readAllMonths<RunRecord>("runs"),
    readNotifications: () => readAllMonths<NotificationRecord>("notifications"),
    readCronProbes: () => readAllMonths<CronProbeRecord>("cronProbes"),

    async saveQuarantine(entry) {
      const [year, month] = toMonthKey(entry.observedAt).split("-");
      const fileName = `${entry.observedAt.replace(/[:.]/g, "-")}.json.gz`;
      const filePath = resolve("quarantine", year, month, fileName);
      await mkdir(path.dirname(filePath), { recursive: true });
      await writeFile(filePath, gzipSync(JSON.stringify(entry)));
    },

    async readQuarantine(relativePath) {
      const filePath = path.resolve(rootDir, relativePath);
      if (!filePath.startsWith(`${path.resolve(rootDir, "quarantine")}${path.sep}`)) {
        throw new Error(`不在隔離區內的路徑：${relativePath}`);
      }
      return JSON.parse(gunzipSync(await readFile(filePath)).toString("utf8")) as QuarantineEntry;
    },

    async readState() {
      const filePath = resolve("state.json");
      if (!existsSync(filePath)) return null;
      return JSON.parse(await readFile(filePath, "utf8")) as ProjectedState;
    },

    writeState: (state) => writeJsonAtomic(resolve("state.json"), state),
    writeInsights: (insights) => writeJsonAtomic(resolve("insights.json"), insights),
    hasLegacyState: async () => existsSync(resolve("legacy", "state.json")),
  };
}

function assertContentHash(hash: string): void {
  if (!CONTENT_HASH_PATTERN.test(hash)) throw new Error(`不合法的快照 hash：${hash}`);
}

/** ISO 時間 → UTC 的 `YYYY-MM` */
function toMonthKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error(`不合法的時間：${iso}`);
  return date.toISOString().slice(0, 7);
}
