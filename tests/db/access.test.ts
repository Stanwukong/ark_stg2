import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createTestDb, type TestDb, type User } from "./harness";
import { addSampleRecords } from "./sample";

let t: TestDb;
let sample: Awaited<ReturnType<typeof addSampleRecords>>;
let relations: string[];
let tables: string[];
beforeAll(async () => {
  t = await createTestDb();
  sample = await addSampleRecords(t);
  const rows = await t.admin(
    "select relname as name, relkind::text as kind from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm') order by 1");
  relations = rows.map((row) => String(row.name));
  tables = rows.filter((row) => row.kind === "r").map((row) => String(row.name));
});
afterAll(() => t.db.close());

const everything = async (user: User) => {
  const seen: Record<string, string> = {};
  for (const name of relations) {
    seen[name] = (await t.as(user, `select x::text as row from public.${name} x`)).map((row) => row.row).join("\n");
  }
  return seen;
};
const companyTables = ["companies", "accounts", "transactions", "transaction_emails", "raw_emails",
  "extraction_outcomes", "alerts", "alert_transactions", "alert_notes", "ai_reports"];

describe("reading", () => {
  test.each([["viewer.alpha", "alpha", "horizon"], ["viewer.horizon", "horizon", "alpha"]] as const)(
    "%s reads their own company in every table and nothing of the other", async (user, own, other) => {
      const seen = await everything(user);
      for (const name of companyTables) expect(seen[name], name).not.toBe("");
      const names = { alpha: "Alpha Commodities", horizon: "Horizon Trading" };
      expect(seen.companies).toContain(names[own]);
      for (const [name, rows] of Object.entries(seen)) {
        for (const secret of [`MARK-${other.toUpperCase()}`, names[other], ...Object.values(sample[other]), "MARK-UNMATCHED", "MARK-BATCH"]) {
          expect(rows.includes(secret), `${name} shows ${secret}`).toBe(false);
        }
      }
      for (const name of ["import_batches", "email_reviews", "ai_requests", "audit_log"]) expect(seen[name], name).toBe("");
      expect(seen.profiles.split("\n")).toHaveLength(1);
      expect(seen.company_access.split("\n")).toHaveLength(1);
    });

  test("officers read both companies and unmatched emails, but not the audit log", async () => {
    const seen = await everything("officer");
    for (const name of companyTables) {
      const rows = await t.admin(`select count(*)::int as n from public.${name}`);
      expect(seen[name].split("\n"), name).toHaveLength(rows[0].n as number);
    }
    expect(seen.raw_emails).toContain("MARK-UNMATCHED");
    expect(seen.audit_log).toBe("");
  });

  test("admins read every table", async () => {
    for (const [name, rows] of Object.entries(await everything("admin"))) expect(rows, name).not.toBe("");
  });

  test("anonymous users can read no table and call no function", async () => {
    for (const name of relations) {
      await expect(t.as("anon", `select 1 from public.${name}`), name).rejects.toThrow(/permission denied/);
    }
    expect(await t.admin(`
      select p.oid::regprocedure::text as name from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
        and has_function_privilege('anon', p.oid, 'execute')`)).toEqual([]);
  });

  test("RLS is on for every table, and every view respects it", async () => {
    expect(await t.admin(`
      select relname from pg_class where relnamespace = 'public'::regnamespace
        and ((relkind = 'r' and not relrowsecurity) or relkind = 'm'
          or (relkind = 'v' and not coalesce(reloptions @> '{security_invoker=true}', false)))`)).toEqual([]);
  });
});

describe("writing", () => {
  const fingerprint = async () => {
    const result: Record<string, unknown> = {};
    for (const name of tables) {
      [result[name]] = await t.admin(`select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) as hash from public.${name} x`);
    }
    return result;
  };

  test("viewers can change nothing", async () => {
    const before = await fingerprint();
    for (const name of tables) {
      const columns = await t.admin(
        "select column_name as name from information_schema.columns where table_schema = 'public' and table_name = $1 and is_identity = 'NO'", [name]);
      for (const { name: column } of columns) {
        await t.as("viewer.alpha", `update public.${name} set ${column} = default`).catch(() => {});
      }
      await t.as("viewer.alpha", `delete from public.${name}`).catch(() => {});
      await expect(t.as("viewer.alpha", `insert into public.${name} default values`), name).rejects.toThrow(/permission denied|row-level security/);
    }
    await expect(t.as("viewer.alpha", "insert into public.alert_notes (alert_id, body) values ($1, 'x')", [sample.alpha.alert]))
      .rejects.toThrow(/row-level security/);
    expect(await fingerprint()).toEqual(before);
  });

  test("only admins change thresholds, and nothing else about a company", async () => {
    const change = "update public.companies set liquidity_floor = 2500000 where name = 'Alpha Commodities' returning id";
    expect(await t.as("officer", change)).toEqual([]);
    expect(await t.as("admin", change)).toHaveLength(1);
    await expect(t.as("admin", "update public.companies set name = 'x'")).rejects.toThrow(/permission denied/);

    const [entry] = await t.as("admin",
      `select p.role, before ->> 'liquidity_floor' as before, after ->> 'liquidity_floor' as after
       from public.audit_log a join public.profiles p on p.id = a.actor_id where table_name = 'companies' and action = 'update'`);
    expect(entry).toEqual({ role: "admin", before: "2000000.00", after: "2500000.00" });
  });

  test("staff add notes under their own name only", async () => {
    await t.as("officer", "insert into public.alert_notes (alert_id, body) values ($1, 'Called the bank')", [sample.alpha.alert]);
    const [note] = await t.admin(
      "select u.email from public.alert_notes n join auth.users u on u.id = n.author_id where n.body = 'Called the bank'");
    expect(note.email).toBe("officer@monitoring.example");
    await expect(t.as("officer",
      "insert into public.alert_notes (alert_id, body, author_id) select $1, 'x', id from public.profiles where role = 'admin'", [sample.alpha.alert]))
      .rejects.toThrow(/permission denied/);
  });

  test("staff cannot post or edit records directly", async () => {
    for (const user of ["officer", "admin"] as const) {
      for (const sql of ["update public.transactions set amount = 1", "delete from public.transactions",
        "update public.raw_emails set body = 'x'", "update public.alerts set status = 'resolved'",
        "delete from public.audit_log", "insert into public.profiles (id, role, full_name) values (gen_random_uuid(), 'admin', 'x')",
        "update public.accounts set opening_balance = 1"]) {
        await expect(t.as(user, sql), `${user}: ${sql}`).rejects.toThrow(/permission denied/);
      }
    }
  });
});

describe("integrity", () => {
  test("history cannot be changed, even by the database owner", async () => {
    for (const name of ["raw_emails", "extraction_outcomes", "transactions", "transaction_emails", "import_batches",
      "alert_notes", "email_reviews", "ai_reports", "ai_requests", "audit_log"]) {
      await expect(t.admin(`delete from public.${name}`), name).rejects.toThrow(/append-only/);
    }
    await expect(t.admin("update public.raw_emails set body = 'x'")).rejects.toThrow(/append-only/);
  });

  test("history can be cleared only in a database marked as a demo", async () => {
    await t.db.transaction(async (tx) => {
      await tx.exec("truncate public.audit_log");
      await tx.rollback();
    });
    await t.db.transaction(async (tx) => {
      await tx.exec("delete from private.demo_environment");
      await expect(tx.exec("truncate public.audit_log")).rejects.toThrow(/append-only/);
      await tx.rollback();
    });
    expect((await t.admin("select 1 from private.demo_environment"))).toHaveLength(1);
  });

  const post = (reference: string, amount = "100") => t.admin(
    `insert into public.transactions (company_id, account_id, reference, type, amount, occurred_at)
     select company_id, id, $1, 'debit', $2, now() from public.accounts where suffix = '1234'`, [reference, amount]);

  test("one account cannot hold a reference twice, and amounts must be above zero", async () => {
    await expect(post("MARK-ALPHA")).rejects.toThrow(/duplicate key/);
    await expect(post("mark-alpha")).rejects.toThrow(/check constraint/);
    await expect(post("NEW", "0")).rejects.toThrow(/check constraint/);
  });

  test("an alert cannot point at another company's transaction", async () => {
    for (const company of [sample.alpha.company, sample.horizon.company]) {
      await expect(t.admin("insert into public.alert_transactions values ($1, $2, $3)",
        [sample.alpha.alert, sample.horizon.transaction, company])).rejects.toThrow(/foreign key/);
    }
  });
});

// Last, because it removes the viewer's access.
test("a viewer with no assigned company reads nothing", async () => {
  await t.admin("delete from public.company_access where user_id = (select id from auth.users where email = 'viewer.horizon@monitoring.example')");
  const seen = await everything("viewer.horizon");
  for (const name of companyTables) expect(seen[name], name).toBe("");
});
