import pg from "pg";
import { getDatabaseUrl } from "./env";

const { Pool } = pg;

export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
  rowCount?: number | null;
}

export interface DbClientLike {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResultLike<T>>;
  release(err?: Error | boolean): void;
}

export interface DbPoolLike {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResultLike<T>>;
  connect(): Promise<DbClientLike>;
  end?: () => Promise<void>;
}

type PoolFactory = (connectionString: string) => DbPoolLike;

let customPoolFactory: PoolFactory | null = null;
let cachedPool: DbPoolLike | null = null;
let cachedUrl: string | null = null;
let schemaReadyPromise: Promise<void> | null = null;
let schemaReadyUrl: string | null = null;

function shouldUseSsl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca";
    }
    return true;
  } catch {
    return true;
  }
}

function defaultPoolFactory(connectionString: string): DbPoolLike {
  const useSsl = shouldUseSsl(connectionString);
  return new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
    ...(useSsl ? { ssl: { rejectUnauthorized: true } } : {}),
  }) as unknown as DbPoolLike;
}

export function setDbPoolFactoryForTests(factory: PoolFactory | null): void {
  customPoolFactory = factory;
  cachedPool = null;
  cachedUrl = null;
  schemaReadyPromise = null;
  schemaReadyUrl = null;
}

export function getDbPool(): DbPoolLike {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL / POSTGRES_URL is not configured.");
  }
  if (cachedPool && cachedUrl === url) {
    return cachedPool;
  }
  const factory = customPoolFactory ?? defaultPoolFactory;
  cachedPool = factory(url);
  cachedUrl = url;
  schemaReadyPromise = null;
  schemaReadyUrl = null;
  return cachedPool;
}

export async function ensureDbSchema(): Promise<void> {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL / POSTGRES_URL is not configured.");
  }
  if (schemaReadyPromise && schemaReadyUrl === url) {
    return schemaReadyPromise;
  }

  const pool = getDbPool();
  const promise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_diaries (
        user_id TEXT PRIMARY KEY,
        diary_json JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS partner_cheers (
        day_key TEXT NOT NULL,
        target_member_id TEXT NOT NULL,
        cheer_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day_key, target_member_id)
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS revoked_sessions (
        jti TEXT PRIMARY KEY,
        exp_sec BIGINT NOT NULL
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_revoked_sessions_exp ON revoked_sessions (exp_sec)
    `);
  })();

  schemaReadyPromise = promise;
  schemaReadyUrl = url;
  try {
    await promise;
  } catch (err) {
    if (schemaReadyPromise === promise) {
      schemaReadyPromise = null;
      schemaReadyUrl = null;
    }
    throw err;
  }
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    const pool = getDbPool();
    await pool.query("SELECT 1");
    await ensureDbSchema();
    return true;
  } catch {
    return false;
  }
}
