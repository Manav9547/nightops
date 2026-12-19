import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
import { runId } from "./run-id.ts";

export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export type Mode = "lab" | "dry-run" | "live";
export type Receipt = {
  seq: number;
  utc: string;
  role: string;
  action: string;
  outcome: string;
  ms: number;
  detail: string;
  digest: string;
};
export type Meta = {
  id: string;
  mode: Mode;
  revision: string;
  configHash: string;
  started: string;
};

// Presentation-only IPC: a disconnected console must never affect ledger work.
function notify(message: { type: "receipt"; receipt: Receipt } | { type: "role"; role: string }) {
  if (!process.connected || !process.send) return;
  try {
    process.send(message, () => {});
  } catch {
    // The parent may have closed its IPC channel.
  }
}

export class Ledger {
  private pending: Receipt[] | undefined;
  readonly db: DatabaseSync;
  private readonly lease: DatabaseSync;
  readonly meta: Meta;

  constructor(root: string, meta: Meta) {
    const id = runId(meta.id);
    const dir = join(root, meta.mode, id);
    mkdirSync(dir, { recursive: true });
    let opened: DatabaseSync | undefined;
    this.lease = new DatabaseSync(join(root, "lease.sqlite"));
    try {
      this.lease.exec("PRAGMA busy_timeout=0; BEGIN IMMEDIATE");
      opened = new DatabaseSync(join(dir, "run.sqlite"));
      this.db = opened;
      this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS facts(k TEXT PRIMARY KEY, value TEXT NOT NULL, digest TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,utc TEXT NOT NULL,role TEXT NOT NULL,action TEXT NOT NULL,outcome TEXT NOT NULL,ms INTEGER NOT NULL,detail TEXT NOT NULL,digest TEXT NOT NULL);`);
      const saved = this.read<Meta>("meta");
      if (saved) {
        assert.deepEqual(
          { ...meta, started: saved.started },
          saved,
          "Refusing resume on changed configuration or revision",
        );
      } else this.save("meta", meta);
      this.meta = saved ?? meta;
    } catch (e) {
      opened?.close();
      this.lease.close();
      throw e;
    }
  }
  read<T>(key: string): T | undefined {
    const row = this.db.prepare("SELECT value,digest FROM facts WHERE k=?").get(key);
    if (!row) return;
    assert.ok(
      typeof row.value === "string" && hash(row.value) === row.digest,
      "Corrupt artifact: " + key,
    );
    return JSON.parse(row.value) as T;
  }
  save(key: string, value: unknown) {
    const body = JSON.stringify(value);
    this.db.prepare("INSERT OR REPLACE INTO facts VALUES(?,?,?)").run(key, body, hash(body));
  }
  atomic<T>(work: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    this.pending = [];
    try {
      const result = work();
      this.db.exec("COMMIT");
      for (const receipt of this.pending) notify({ type: "receipt", receipt });
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      this.pending = undefined;
    }
  }
  event(
    role: string,
    action: string,
    outcome: string,
    detail = "",
    ms = 0,
    digest = "",
    utc = new Date().toISOString(),
  ) {
    const result = this.db
      .prepare("INSERT INTO events(utc,role,action,outcome,ms,detail,digest) VALUES(?,?,?,?,?,?,?)")
      .run(utc, role, action, outcome, Math.round(ms), detail, digest);
    const receipt: Receipt = {
      seq: Number(result.lastInsertRowid),
      utc,
      role,
      action,
      outcome,
      ms: Math.round(ms),
      detail,
      digest,
    };
    if (this.pending) this.pending.push(receipt);
    else notify({ type: "receipt", receipt });
  }
  events() {
    return this.db.prepare("SELECT * FROM events ORDER BY seq").all() as unknown as Receipt[];
  }
  active(role: string) {
    notify({ type: "role", role });
  }
  async step(role: string, key: string, work: () => Promise<string>) {
    const saved = this.read<string>("done:" + key);
    if (saved !== undefined) return saved;
    this.active(role);
    const start = performance.now();
    const output = await work();
    this.atomic(() => {
      this.save("done:" + key, output);
      this.event(role, key, "completed", "", performance.now() - start, hash(output));
    });
    this.active("");
    return output;
  }
  close() {
    this.db.close();
    this.lease.close();
  }
}
