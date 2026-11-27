// Thin synchronous wrapper around sql.js (SQLite compiled to WebAssembly).
// The database lives in memory and is written to a normal .sqlite file on disk
// shortly after every change, so you can open data/saafstop.sqlite with any
// SQLite tool.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { SCHEMA } from './schema';

const require = createRequire(import.meta.url);

export type Row = Record<string, SqlValue>;
export type Param = SqlValue | boolean | undefined;

export class DB {
  private timer: NodeJS.Timeout | null = null;

  private constructor(
    private sql: Database,
    readonly file: string | null,
  ) {}

  static async open(file: string | null): Promise<DB> {
    const SQL = await initSqlJs({
      locateFile: (f: string) => require.resolve(`sql.js/dist/${f}`),
    });
    let sql: Database;
    if (file && fs.existsSync(file)) {
      sql = new SQL.Database(fs.readFileSync(file));
    } else {
      sql = new SQL.Database();
    }
    const db = new DB(sql, file);
    db.sql.exec(SCHEMA);
    return db;
  }

  private bind(params: Param[]): SqlValue[] {
    return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
  }

  all<T = Row>(query: string, params: Param[] = []): T[] {
    const st = this.sql.prepare(query);
    try {
      st.bind(this.bind(params));
      const rows: T[] = [];
      while (st.step()) rows.push(st.getAsObject() as T);
      return rows;
    } finally {
      st.free();
    }
  }

  get<T = Row>(query: string, params: Param[] = []): T | undefined {
    return this.all<T>(query, params)[0];
  }

  run(query: string, params: Param[] = []): void {
    this.sql.run(query, this.bind(params));
    this.schedulePersist();
  }

  exec(query: string): void {
    this.sql.exec(query);
    this.schedulePersist();
  }

  /** Runs fn inside a transaction; rolls back if it throws. */
  tx<T>(fn: () => T): T {
    this.sql.exec('BEGIN');
    try {
      const out = fn();
      this.sql.exec('COMMIT');
      this.schedulePersist();
      return out;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }

  private schedulePersist() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.persistNow();
    }, 250);
  }

  persistNow() {
    if (!this.file) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(this.sql.export()));
    fs.renameSync(tmp, this.file);
  }

  /** Drops every table and recreates the schema (used by "reset to seed"). */
  wipe() {
    const tables = this.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    );
    for (const t of tables) this.sql.exec(`DROP TABLE IF EXISTS "${t.name}"`);
    this.sql.exec(SCHEMA);
  }

  close() {
    this.persistNow();
    this.sql.close();
  }
}

let counter = 0;
/** Short, sortable-enough unique id with a readable prefix. */
export function newId(prefix: string): string {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
