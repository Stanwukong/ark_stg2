import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { demoAccounts, demoEmail } from "../../src/lib/demo";

const root = join(import.meta.dirname, "..", "..");
const migrations = join(root, "supabase", "migrations");
const seed = join(root, "supabase", "seed.sql");

export type Row = Record<string, unknown>;
export type User = (typeof demoAccounts)[number]["user"];

/** An in-memory Postgres with the real migrations and seed applied. */
export async function createTestDb() {
  return helpers(await build());
}

/** Builds one database and returns a function that copies it, which is much faster than building one for each test. */
export async function createTemplate(prepare?: (t: TestDb) => Promise<unknown>) {
  const template = await build();
  await prepare?.(helpers(template));
  return { copy: async () => helpers((await template.clone()) as PGlite), close: () => template.close() };
}

async function build() {
  const db = await PGlite.create();
  await db.exec(readFileSync(join(root, "tests", "db", "supabase-stub.sql"), "utf8"));
  if (existsSync(migrations)) {
    for (const file of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(migrations, file), "utf8"));
    }
  }
  for (const { user } of demoAccounts) {
    await db.query("insert into auth.users (email) values ($1)", [demoEmail(user)]);
  }
  if (existsSync(seed)) await db.exec(readFileSync(seed, "utf8"));
  return db;
}

function helpers(db: PGlite) {
  /** Runs one query as the table owner, bypassing RLS. */
  const admin = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows;

  /** Runs one query as a signed-in user, the way Supabase's API does. */
  const as = async (user: User | "anon", sql: string, params: unknown[] = []) => {
    const [account] = user === "anon" ? [] : await admin("select id from auth.users where email = $1", [demoEmail(user)]);
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [account ? JSON.stringify({ sub: account.id }) : ""]);
      await tx.exec(`set local role ${user === "anon" ? "anon" : "authenticated"}`);
      return (await tx.query<Row>(sql, params)).rows;
    });
  };

  return { db, admin, as };
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;
