import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createTemplate, type TestDb } from "./harness";
import { checkTotals, expected, fixture, importBytes, importFixture } from "./import-helpers";

let template: Awaited<ReturnType<typeof createTemplate>>;
let t: TestDb;
beforeAll(async () => {
  template = await createTemplate((db) => importFixture(db, "transaction_alerts.mbox"));
});
afterAll(() => template.close());
beforeEach(async () => {
  t = await template.copy();
});
afterEach(() => t.db.close());

const list = (rule: string, company = "Alpha Commodities") => t.admin(
  `select a.id, a.trigger_reference as ref, a.measured_value::text as measured, a.threshold_value::text as threshold, a.status::text as status,
     a.starts_at, a.ends_at, a.transactions, a.notes, a.counterparty from public.alert_overview a join public.companies c on c.id = a.company_id
   where a.rule::text = $1 and c.name = $2 and a.status <> 'cleared' order by a.starts_at, a.trigger_reference`, [rule, company]);
const setLimit = (column: string, value: number, company = "Alpha Commodities") =>
  t.as("admin", `update public.companies set ${column} = $1 where name = $2 returning id`, [value, company]);
const setStatus = (id: unknown, status: string, note: string | null = null) =>
  t.as("officer", "select public.set_alert_status($1, $2::public.alert_status, $3)", [id, status, note]);
const everything = async () => (await t.admin(
  `select md5(string_agg(x, ',' order by x)) as hash from (select a::text as x from public.alerts a union all select l::text from public.alert_transactions l) y`))[0].hash;
let sent = 0;
const post = (reference: string, type: string, amount: string, date: string, narration = "Transfer to Packaging") => importBytes(t, "test.mbox", Buffer.from(
  `From x Thu Dec 31 21:00:00 2026\nFrom: alerts@bank-a.example\nMessage-ID: <${sent++}@test.example>\n\nAccount: ******1234\nTransaction Type: ${type}\nAmount: NGN ${amount}\nTransaction Date: ${date} WAT\nNarration: ${narration}\nReference: ${reference}\n`));

describe("rules", () => {
  test("each low-liquidity period lists its transactions, lowest balance and dates", async () => {
    const periods = await list("low_liquidity");
    expect(periods).toHaveLength(22);
    expect(periods.reduce((sum, row) => sum + (row.transactions as number), 0)).toBe(40);
    const [ledger] = await t.admin(
      `select min(l.estimated_balance)::text as lowest, bool_and(l.below_floor) as all_below from public.alert_transactions a
       join public.account_ledger l using (transaction_id) where a.alert_id = $1`, [periods[1].id]);
    expect(periods[1]).toMatchObject({ ref: "TXN016", measured: ledger.lowest, threshold: "2000000.00", transactions: 3 });
    expect(ledger.all_below).toBe(true);
    expect((periods[1].ends_at as Date).getTime()).toBeGreaterThan((periods[1].starts_at as Date).getTime());
    expect(await list("low_liquidity", "Horizon Trading")).toEqual([]);
  });

  test("the extra indicators", async () => {
    expect(await list("failed_debit")).toMatchObject([{ measured: "7500000.00", threshold: null, transactions: 0 }]);
    const [outflow, ...rest] = await list("net_outflow");
    expect(rest).toEqual([]);
    expect(outflow).toMatchObject({ measured: "3.00", threshold: "3.00" });
    expect(outflow.starts_at).toEqual(new Date((await t.admin("select min(occurred_at) as at from public.account_ledger where day = '2026-12-24' and company_id = (select id from public.companies where name = 'Alpha Commodities')"))[0].at as Date));
    expect(await list("counterparty_concentration")).toMatchObject([{ counterparty: "XYZ Suppliers", measured: "22.30", threshold: "20.00", transactions: 7 }]);
    for (const rule of ["failed_debit", "net_outflow", "counterparty_concentration"]) expect(await list(rule, "Horizon Trading"), rule).toEqual([]);
  });

  test("exactly on a limit raises nothing", async () => {
    await setLimit("large_transfer_limit", 8_500_000);
    expect(await list("large_outgoing")).toEqual([]);
    await setLimit("large_transfer_limit", 8_499_999.99);
    expect((await list("large_outgoing")).map((row) => row.ref)).toEqual(["TXN002"]);
    await setLimit("liquidity_floor", 395_000);
    expect(await list("low_liquidity")).toEqual([]);
    await setLimit("liquidity_floor", 395_000.01);
    expect((await list("low_liquidity")).map((row) => row.ref)).toEqual(["TXN026"]);
  });

  test("a period with no recovery is still open-ended", async () => {
    await importFixture(t, "extra_batch.mbox");
    expect(await list("low_liquidity", "Horizon Trading")).toMatchObject([{ ref: "HB092", ends_at: null, transactions: 2 }]);
  });
});

describe("recalculating", () => {
  test("importing the same emails again changes no alert", async () => {
    const before = await everything();
    await importFixture(t, "transaction_alerts_raw.csv");
    expect(await everything()).toBe(before);
  });

  test("the order in which emails arrive makes no difference", async () => {
    const fresh = await createTemplate();
    t = (await t.db.close(), await fresh.copy());
    const file = fixture("transaction_alerts.mbox");
    for (const part of [2, 0, 1]) await importBytes(t, "transaction_alerts.mbox", file, "officer", (i) => i % 3 === part);
    await checkTotals(t, expected.supplied_dataset);
    await fresh.close();
  });

  test("a resolved alert keeps its notes and stays resolved until its facts change", async () => {
    const [first, second] = await list("low_liquidity");
    await setStatus(first.id, "resolved", "Funds were expected");
    await setStatus(second.id, "resolved", "Owner called");
    await t.as("officer", "insert into public.alert_notes (alert_id, body) values ($1, 'Extra detail')", [second.id]);
    await importFixture(t, "extra_batch.mbox");
    expect((await list("low_liquidity")).slice(0, 2)).toMatchObject([{ status: "resolved" }, { status: "resolved" }]);

    // A late debit inside the second period lowers its balance.
    await post("LATE1", "DEBIT", "100.00", (await t.admin("select to_char(starts_at at time zone 'Africa/Lagos' + interval '1 minute', 'DD-Mon-YYYY HH24:MI') as at from public.alerts where id = $1", [second.id]))[0].at as string);
    const after = await list("low_liquidity");
    expect(after[0]).toMatchObject({ id: first.id, status: "resolved" });
    expect(after[1]).toMatchObject({ id: second.id, status: "open", transactions: 4, notes: 2 });
    // TXN095 left the balance exactly on the floor. The late debit takes it below, so it starts a period.
    expect(after).toHaveLength(24);
    expect(after.at(-1)).toMatchObject({ ref: "TXN095", measured: "1999900.00", status: "open" });
  });

  test("a late debit that starts a period earlier moves the alert and keeps its notes", async () => {
    const [first] = await list("low_liquidity");
    await setStatus(first.id, "acknowledged", "Watching");
    await post("LATE2", "DEBIT", "9,000,000.00", "21-Dec-2026 10:00");
    const [moved] = await list("low_liquidity");
    expect(moved).toMatchObject({ id: first.id, ref: "LATE2", status: "acknowledged", notes: 1 });
  });

  test("raising the floor merges periods, and lowering it brings the originals back", async () => {
    const before = await list("low_liquidity");
    await setStatus(before[3].id, "resolved", "Explained by the customer");
    const resolved = await list("low_liquidity");
    await setLimit("liquidity_floor", 20_000_000);
    expect(await list("low_liquidity")).toHaveLength(1);
    const [cleared] = await t.admin("select count(*)::int as n from public.alerts where status = 'cleared'");
    expect(cleared.n).toBe(21);
    await setLimit("liquidity_floor", 2_000_000);
    expect(await list("low_liquidity")).toEqual(resolved);
    expect(await t.admin("select 1 from public.alerts where rule = 'low_liquidity'")).toHaveLength(22);
  });

  test("a new payment reopens a resolved concentration alert, and other imports do not", async () => {
    const [alert] = await list("counterparty_concentration");
    await setStatus(alert.id, "resolved", "Known supplier");
    await post("OTHER1", "DEBIT", "10.00", "31-Dec-2026 20:00");
    expect(await list("counterparty_concentration")).toMatchObject([{ id: alert.id, status: "resolved" }]);
    await post("XYZ1", "DEBIT", "10.00", "31-Dec-2026 20:01", "Transfer to XYZ Suppliers");
    expect(await list("counterparty_concentration")).toMatchObject([{ id: alert.id, status: "open", notes: 1, transactions: 8 }]);
  });

  test("a resent failure is not a second alert", async () => {
    const failed = (id: string) => Buffer.from(`From x Thu Dec 31 21:00:00 2026\nFrom: alerts@bank-a.example\nMessage-ID: <${id}@test.example>\n\nAccount: ******1234\nTransaction Type: DEBIT\nAmount: NGN 5.00\nTransaction Date: 30-Dec-2026 17:59 WAT\nReference: TXNFAILED\nStatus: FAILED\n`);
    const before = await list("failed_debit");
    await importBytes(t, "a.mbox", failed("resend"));
    expect(await list("failed_debit")).toEqual(before);
  });
});

describe("access", () => {
  test("only staff can work on an alert, and resolving needs a note", async () => {
    const [{ id }] = await list("large_outgoing");
    await expect(t.as("viewer.alpha", "select public.set_alert_status($1, 'acknowledged')", [id])).rejects.toThrow(/Only an administrator or officer/);
    await expect(setStatus(id, "resolved", " ")).rejects.toThrow(/Write a note/);
    await expect(setStatus(id, "cleared")).rejects.toThrow(/Choose open/);
    await setStatus(id, "acknowledged");
    await expect(setStatus(id, "acknowledged")).rejects.toThrow(/already acknowledged/);
    await setStatus(id, "resolved", "Checked");
    await setStatus(id, "open");
    const trail = await t.as("admin", `select after ->> 'status' as status from public.audit_log where table_name = 'alerts' and record_id = $1 and action = 'update' order by id`, [id]);
    expect(trail.map((row) => row.status)).toEqual(["acknowledged", "resolved", "open"]);
  });

  test("a changed limit records who changed it, and the old and new values", async () => {
    await setLimit("liquidity_floor", 3_000_000);
    const [entry] = await t.as("admin", `select p.role::text as role, a.before ->> 'liquidity_floor' as old, a.after ->> 'liquidity_floor' as new
      from public.audit_log a join public.profiles p on p.id = a.actor_id where a.table_name = 'companies' and a.action = 'update' order by a.id desc limit 1`);
    expect(entry).toEqual({ role: "admin", old: "2000000.00", new: "3000000.00" });
  });

  test("officers cannot change limits, and an impossible limit is refused", async () => {
    expect(await t.as("officer", "update public.companies set concentration_limit_pct = 5 returning id")).toEqual([]);
    await expect(setLimit("concentration_limit_pct", 101)).rejects.toThrow(/check constraint/);
    await expect(setLimit("net_outflow_days", 1)).rejects.toThrow(/check constraint/);
  });

  test("a viewer's balances are complete for their company and empty for others", async () => {
    const own = await t.as("viewer.alpha", "select inflow::text as inflow, estimated_balance::text as balance from public.account_positions");
    expect(own).toEqual([{ inflow: "74300000.00", balance: "2655000.00" }]);
    const [proof] = await t.as("viewer.alpha", "select e.message_id from public.alerts a join public.raw_emails e on e.id = a.email_id");
    expect(proof.message_id).toBe("<failed-a@synthetic.example>");
  });
});
