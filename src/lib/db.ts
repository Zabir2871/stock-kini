import "server-only";
import { Pool, type PoolClient, types } from "pg";
import bcrypt from "bcryptjs";
import { SCHEMA_SQL, SCHEMA_VERSION } from "./schema";
import { DEFAULT_RULES } from "./shared/rules";
import { normalizeIndustry, sectorOf, instrumentType } from "./shared/sectors";

// Return DATE columns as plain "YYYY-MM-DD" strings and BIGINT as numbers.
types.setTypeParser(1082, (v) => v);
types.setTypeParser(20, (v) => Number(v));

declare global {
  // eslint-disable-next-line no-var
  var __skPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __skReady: Promise<void> | undefined;
}

function makePool() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set. See DEPLOY.md.");
  const local = /localhost|127\.0\.0\.1|::1/.test(url);
  const ssl = process.env.DATABASE_SSL === "0" || local ? false : { rejectUnauthorized: false };
  return new Pool({ connectionString: url, ssl, max: 4, idleTimeoutMillis: 10_000 });
}

export function pool(): Pool {
  if (!globalThis.__skPool) globalThis.__skPool = makePool();
  return globalThis.__skPool;
}

/** Creates tables, default settings and the superuser the first time the app talks to a new database. */
export function ensureReady(): Promise<void> {
  if (!globalThis.__skReady) {
    globalThis.__skReady = init().catch((e) => {
      globalThis.__skReady = undefined;
      throw e;
    });
  }
  return globalThis.__skReady;
}

async function init() {
  const p = pool();
  try {
    const r = await p.query("SELECT value FROM settings WHERE key = 'schema_version'");
    if (r.rows[0]?.value === SCHEMA_VERSION) {
      await seedSuperuser();
      return;
    }
  } catch {
    /* tables missing: fall through and create them */
  }
  const c = await p.connect();
  try {
    await c.query("SELECT pg_advisory_lock(54105410)");
    await c.query(SCHEMA_SQL);
    await c.query(
      `INSERT INTO settings (key, value) VALUES ('rules', $1) ON CONFLICT (key) DO NOTHING`,
      [JSON.stringify(DEFAULT_RULES)]
    );
    await c.query(
      `INSERT INTO settings (key, value) VALUES ('schema_version', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify(SCHEMA_VERSION)]
    );
    // v2: reasoning became optional. Flip the stored rule once; the superuser can turn it back on.
    const done = await c.query("SELECT 1 FROM settings WHERE key = 'migr_v2_rationale_optional'");
    if (!done.rowCount) {
      await c.query(`UPDATE settings SET value = jsonb_set(value, '{requireRationale}', 'false') WHERE key = 'rules'`);
      await c.query(`INSERT INTO settings (key, value) VALUES ('migr_v2_rationale_optional', 'true') ON CONFLICT DO NOTHING`);
    }
    // v2.1: v2's "Fill industries" mislabelled companies (e.g. IDLC as Textile). Rebuild every industry from
    // the stored DSE profile; anything without a profile is cleared and refilled from DSE's company list.
    const fix = await c.query("SELECT 1 FROM settings WHERE key = 'migr_v21_industries'");
    if (!fix.rowCount) {
      const rows = (await c.query("SELECT symbol, details->>'sector' AS s FROM companies WHERE industry_source IS DISTINCT FROM 'manual'")).rows;
      for (const r of rows) {
        const ind = normalizeIndustry(r.s);
        await c.query("UPDATE companies SET industry = $2, sector = $3, instrument_type = $4, industry_source = $5 WHERE symbol = $1", [
          r.symbol,
          ind,
          ind ? sectorOf(ind) : null,
          instrumentType(r.symbol, ind),
          ind ? "profile" : null,
        ]);
      }
      await c.query("DELETE FROM live_meta WHERE key = 'companyListAt'");
      await c.query(`INSERT INTO settings (key, value) VALUES ('migr_v21_industries', 'true') ON CONFLICT DO NOTHING`);
    }
  } finally {
    await c.query("SELECT pg_advisory_unlock(54105410)").catch(() => {});
    c.release();
  }
  await seedSuperuser();
}

async function seedSuperuser() {
  const name = process.env.SUPERUSER_NAME || "Zabir";
  const pass = process.env.SUPERUSER_PASSWORD || "54105410";
  const r = await pool().query("SELECT id FROM users WHERE lower(username) = lower($1)", [name]);
  if (r.rowCount) {
    await pool().query("UPDATE users SET role = 'admin', disabled = FALSE WHERE id = $1 AND role <> 'admin'", [r.rows[0].id]);
    return;
  }
  const hash = await bcrypt.hash(pass, 10);
  await pool().query(
    `INSERT INTO users (username, display_name, password_hash, role) VALUES ($1, $1, $2, 'admin')
     ON CONFLICT DO NOTHING`,
    [name, hash]
  );
}

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureReady();
  const r = await pool().query(text, params as any[]);
  return r.rows as T[];
}

export async function q1<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensureReady();
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function audit(actorId: number | null, action: string, targetUserId: number | null, details: unknown) {
  await q("INSERT INTO audit_log (actor_id, action, target_user_id, details) VALUES ($1,$2,$3,$4)", [
    actorId,
    action,
    targetUserId,
    JSON.stringify(details ?? null),
  ]).catch(() => {});
}
