import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { samples } from "../../src/lib/demo";
import { createTestDb, type TestDb } from "./harness";
import { checkResults, expected, fixture, importFixture } from "./import-helpers";
import { addSampleRecords } from "./sample";

let t: TestDb;
const tables: string[] = [];
beforeAll(async () => {
  t = await createTestDb();
  tables.push(...(await t.admin("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")).map((row) => String(row.name)));
});
afterAll(() => t.db.close());

const contents = async (names: string[]) => Object.fromEntries(await Promise.all(names.map(async (name) =>
  [name, (await t.admin(`select x::text as row from public.${name} x order by 1`)).map((row) => row.row)])));
const reset = (user: string) => t.admin("select public.reset_demo((select id from auth.users where email = $1))", [`${user}@monitoring.example`]);

test("a reset restores the state before any import, and keeps the AI request count", async () => {
  const kept = tables.filter((name) => !["ai_requests", "audit_log"].includes(name));
  const before = await contents(kept);
  await addSampleRecords(t);
  await importFixture(t, "transaction_alerts.mbox");
  await t.as("admin", "update public.companies set liquidity_floor = 1, large_transfer_limit = 2, net_outflow_days = 9, concentration_limit_pct = 50 returning id");
  const requests = await contents(["ai_requests"]);
  expect(requests.ai_requests).not.toEqual([]);

  await reset("officer");
  expect(await contents(kept)).toEqual(before);
  expect(await contents(["ai_requests"])).toEqual(requests);
  expect(await t.admin("select action, u.email from public.audit_log a join auth.users u on u.id = a.actor_id"))
    .toEqual([{ action: "reset", email: "officer@monitoring.example" }]);
});

test("the supplied emails give the expected results again after a reset", async () => {
  await checkResults(t, [await importFixture(t, "transaction_alerts.mbox")], expected.supplied_dataset);
});

test("only the server can reset, for staff, in a demo", async () => {
  for (const user of ["anon", "viewer.alpha", "officer", "admin"] as const) {
    await expect(t.as(user, "select public.reset_demo(gen_random_uuid())"), user).rejects.toThrow(/permission denied/);
  }
  await expect(reset("viewer.alpha")).rejects.toThrow("Only staff can reset the demo");
  await t.admin("delete from private.demo_environment");
  await expect(reset("admin")).rejects.toThrow("This is not a demo");
  expect(await t.admin("select 1 from public.transactions limit 1")).toHaveLength(1);
});

test("the sample files offered for download are the fixtures", () => {
  for (const { file } of samples) expect(readFileSync(join(import.meta.dirname, "..", "..", "public", "samples", file)).equals(fixture(file)), file).toBe(true);
});
