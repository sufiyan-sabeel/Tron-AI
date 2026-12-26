import initSqlJs, { type Database as SqlJsDatabase } from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Small synchronous SQLite layer over sql.js (SQLite compiled to WebAssembly).
 *
 * The whole database lives in memory and is snapshotted to disk after writes
 * (debounced, written atomically). It exposes the subset of the better-sqlite3
 * API this project uses: exec / prepare(sql).get|all|run / transaction / pragma.
 *
 * The file on disk is a standard SQLite database, so it can be opened with any
 * SQLite tool.
 */

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Statement {
  run(...params: unknown[]): RunResult;
  get<T = any>(...params: unknown[]): T | undefined;
  all<T = any>(...params: unknown[]): T[];
}

export interface Db {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  transaction<T extends (...args: any[]) => any>(fn: T): (...args: Parameters<T>) => ReturnType<T>;
  pragma(sql: string): void;
  close(): void;
  flush(): void;
}

function normalize(params: unknown[]): any[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

export async function openDatabase(file: string): Promise<Db> {
  const SQL = await initSqlJs();
  let raw: SqlJsDatabase;
  if (fs.existsSync(file) && fs.statSync(file).size > 0) {
    raw = new SQL.Database(fs.readFileSync(file));
  } else {
    raw = new SQL.Database();
  }

  let dirty = false;
  let timer: NodeJS.Timeout | null = null;

  function flush(): void {
    if (!dirty) return;
    dirty = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const bytes = raw.export();
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(bytes));
    fs.renameSync(tmp, file);
  }

  function touch(): void {
    dirty = true;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        flush();
      } catch (err) {
        console.error('Failed to persist database snapshot:', err);
      }
    }, 400);
    timer.unref?.();
  }

  function lastInsertRowid(): number {
    const res = raw.exec('SELECT last_insert_rowid()');
    return Number(res?.[0]?.values?.[0]?.[0] ?? 0);
  }

  const db: Db = {
    exec(sql: string) {
      raw.run(sql);
      touch();
    },
    prepare(sql: string): Statement {
      return {
        run(...params: unknown[]): RunResult {
          raw.run(sql, normalize(params));
          const changes = raw.getRowsModified();
          touch();
          return { changes, lastInsertRowid: lastInsertRowid() };
        },
        get<T = any>(...params: unknown[]): T | undefined {
          const stmt = raw.prepare(sql);
          try {
            stmt.bind(normalize(params));
            if (!stmt.step()) return undefined;
            return stmt.getAsObject() as T;
          } finally {
            stmt.free();
          }
        },
        all<T = any>(...params: unknown[]): T[] {
          const stmt = raw.prepare(sql);
          const rows: T[] = [];
          try {
            stmt.bind(normalize(params));
            while (stmt.step()) rows.push(stmt.getAsObject() as T);
            return rows;
          } finally {
            stmt.free();
          }
        },
      };
    },
    transaction<T extends (...args: any[]) => any>(fn: T) {
      return (...args: Parameters<T>): ReturnType<T> => {
        raw.run('BEGIN');
        try {
          const out = fn(...args);
          raw.run('COMMIT');
          touch();
          return out;
        } catch (err) {
          raw.run('ROLLBACK');
          throw err;
        }
      };
    },
    pragma() {
      /* sql.js runs in memory: journal/sync pragmas do not apply */
    },
    flush,
    close() {
      flush();
      raw.close();
    },
  };

  return db;
}

export function resolveDbFile(dataDir: string): string {
  fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, 'tron-ai.sqlite');
}
