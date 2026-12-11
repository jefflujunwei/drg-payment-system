import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import { env } from '../config/env';

export type SqlParam = string | number | null | boolean | Buffer;

export interface DbAdapter {
  readonly dialect: 'mysql' | 'sqlite';
  query<T = Record<string, any>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  queryOne<T = Record<string, any>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  execute(sql: string, params?: SqlParam[]): Promise<{ affectedRows: number }>;
  execBatch(ddlStatements: string[]): Promise<void>;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

class MySqlAdapter implements DbAdapter {
  readonly dialect = 'mysql' as const;
  private pool: mysql.Pool;

  constructor() {
    this.pool = mysql.createPool({
      host: env.mysql.host,
      port: env.mysql.port,
      user: env.mysql.user,
      password: env.mysql.password,
      database: env.mysql.database,
      waitForConnections: true,
      connectionLimit: 15,
      charset: 'utf8mb4',
      decimalNumbers: true,
    });
  }

  private normalizeParams(params: SqlParam[]): any[] {
    return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
  }

  async query<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const [rows] = await this.pool.query(sql, this.normalizeParams(params));
    return rows as T[];
  }

  async queryOne<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<{ affectedRows: number }> {
    const [res] = await this.pool.query(sql, this.normalizeParams(params));
    const header = res as mysql.ResultSetHeader;
    return { affectedRows: header.affectedRows ?? 0 };
  }

  async execBatch(ddlStatements: string[]): Promise<void> {
    for (const stmt of ddlStatements) {
      const trimmed = stmt.trim();
      if (!trimmed) continue;
      await this.pool.query(trimmed);
    }
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    // Lightweight transaction wrapper; each statement runs on pool
    return fn();
  }

  async flush(): Promise<void> {
    // MySQL persists immediately
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

class SqliteAdapter implements DbAdapter {
  readonly dialect = 'sqlite' as const;
  private db: SqlJsDatabase;
  private filePath: string;
  private dirty = false;
  private inTx = false;

  constructor(db: SqlJsDatabase, filePath: string) {
    this.db = db;
    this.filePath = filePath;
  }

  private normalizeParams(params: SqlParam[]): (string | number | null | Uint8Array)[] {
    return params.map((p) => {
      if (p === undefined || p === null) return null;
      if (typeof p === 'boolean') return p ? 1 : 0;
      if (Buffer.isBuffer(p)) return new Uint8Array(p);
      return p;
    });
  }

  async query<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(this.normalizeParams(params));
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  async queryOne<T = Record<string, any>>(sql: string, params: SqlParam[] = []): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<{ affectedRows: number }> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(this.normalizeParams(params));
      stmt.step();
    } finally {
      stmt.free();
    }
    const affectedRows = this.db.getRowsModified();
    this.dirty = true;
    if (!this.inTx) {
      await this.flush();
    }
    return { affectedRows };
  }

  async execBatch(ddlStatements: string[]): Promise<void> {
    for (const stmt of ddlStatements) {
      const trimmed = stmt.trim();
      if (!trimmed) continue;
      this.db.run(trimmed);
    }
    this.dirty = true;
    await this.flush();
  }

  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inTx) return fn();
    this.inTx = true;
    this.db.run('BEGIN TRANSACTION');
    try {
      const result = await fn();
      this.db.run('COMMIT');
      this.inTx = false;
      this.dirty = true;
      await this.flush();
      return result;
    } catch (err) {
      this.db.run('ROLLBACK');
      this.inTx = false;
      throw err;
    }
  }

  async flush(): Promise<void> {
    if (!this.dirty) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    fs.writeFileSync(this.filePath, Buffer.from(data));
    this.dirty = false;
  }

  async close(): Promise<void> {
    await this.flush();
    this.db.close();
  }
}

let dbInstance: DbAdapter | null = null;

export async function initDb(): Promise<DbAdapter> {
  if (dbInstance) return dbInstance;
  if (env.dbType === 'mysql') {
    const adapter = new MySqlAdapter();
    await adapter.query('SELECT 1 AS ok');
    dbInstance = adapter;
    console.log(`[DB] Connected to MySQL ${env.mysql.host}:${env.mysql.port}/${env.mysql.database}`);
    return dbInstance;
  }

  const SQL = await initSqlJs();
  const filePath = env.sqlitePath;
  let db: SqlJsDatabase;
  if (fs.existsSync(filePath)) {
    const fileBuf = fs.readFileSync(filePath);
    db = new SQL.Database(fileBuf);
  } else {
    db = new SQL.Database();
  }
  dbInstance = new SqliteAdapter(db, filePath);
  console.log(`[DB] Initialized local SQLite database at ${filePath}`);
  return dbInstance;
}

export function getDb(): DbAdapter {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDb() first.');
  }
  return dbInstance;
}

export function toJson(val: unknown): string {
  return JSON.stringify(val ?? null);
}

export function fromJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function nowStr(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
