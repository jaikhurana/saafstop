// Browser twin of server/db.ts for the hosted preview: the same SQLite engine
// (sql.js, pure-JavaScript build, no WebAssembly) saved to this browser's
// localStorage instead of a file. The build swaps it in for server/db.ts.
import initSqlJs from 'sql.js/dist/sql-asm.js';
import type { Database, SqlValue } from 'sql.js';
import { SCHEMA } from '../../server/schema';

export type Row = Record<string, SqlValue>;
export type Param = SqlValue | boolean | undefined;

const KEY = 'saafstop.preview.db.v1';

function toB64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b: string): Uint8Array {
  const s = atob(b);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export class DB {
  private timer: ReturnType<typeof setTimeout> | null = null;

  private constructor(
    private sql: Database,
    readonly file: string | null,
  ) {}

  static async open(_file: string | null): Promise<DB> {
    const SQL = await initSqlJs();
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      saved = null;
    }
    let sql: Database;
    try {
      sql = saved ? new SQL.Database(fromB64(saved)) : new SQL.Database();
    } catch {
      sql = new SQL.Database();
    }
    const db = new DB(sql, 'browser');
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
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.persistNow();
    }, 600);
  }

  persistNow() {
    try {
      localStorage.setItem(KEY, toB64(this.sql.export()));
    } catch {
      /* storage blocked or full: the demo still works for this visit */
    }
  }

  wipe() {
    const tables = this.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    for (const t of tables) this.sql.exec(`DROP TABLE IF EXISTS "${t.name}"`);
    this.sql.exec(SCHEMA);
  }

  close() {
    this.persistNow();
    this.sql.close();
  }
}

let counter = 0;
export function newId(prefix: string): string {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
