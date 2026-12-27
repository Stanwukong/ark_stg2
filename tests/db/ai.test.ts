import { afterAll, beforeAll, expect, test } from "vitest";
import { checkReport, type Report } from "../../src/lib/ai/check";
import { factList, type CompanyFacts } from "../../src/lib/ai/facts";
import { plainReport, reportPrompt } from "../../src/lib/ai/report";
import { createTestDb, type TestDb, type User } from "./harness";
import { expected, importFixture } from "./import-helpers";

let t: TestDb;
const ids: Record<string, string> = {};
const names = ["Alpha Commodities", "Horizon Trading"];
beforeAll(async () => {
  t = await createTestDb();
  await importFixture(t, "transaction_alerts.mbox");
  await importFixture(t, "extra_batch.mbox");
  for (const row of await t.admin("select id, name from public.companies")) ids[String(row.name)] = String(row.id);
});
afterAll(() => t.db.close());

const factsFor = async (name: string, user: User = "officer") =>
  (await t.as(user, "select public.company_facts($1) as facts", [ids[name]]))[0].facts as CompanyFacts;
const citing = (text: string, facts: string[]): Report =>
  ({ summary: [{ text, facts }], unusual_activity: [], risks: [], cash_flow: [], recommendations: [] });

test.each(names)("the facts for %s match the expected results", async (name) => {
  const want = expected.after_extra_batch.companies[name];
  const { totals, days, alerts } = await factsFor(name);
  expect(totals).toMatchObject({
    transactions: want.posted, credits: want.credits, debits: want.debits, inflow: want.inflow, outflow: want.outflow, net: want.net,
    estimated_balance: want.estimated_closing, postings_below_floor: want.postings_below_floor, low_periods: want.low_liquidity_episodes.length,
    reported_balances: want.reported_balances, balance_mismatches: want.balance_mismatches.length, days: Object.keys(want.daily).length,
  });
  expect(Object.fromEntries(days.map((d) => [d.day, [d.inflow, d.outflow]])))
    .toEqual(Object.fromEntries(Object.entries(want.daily).map(([day, d]) => [day, [d.inflow, d.outflow]])));
  expect(alerts.filter((a) => a.rule === "large_outgoing").map((a) => a.references)).toEqual(want.large_outgoing.map(({ ref }) => [ref]));
});

test.each(names)("the summary written by code for %s passes the same check as the AI", async (name) => {
  const facts = factList(await factsFor(name));
  const report = plainReport(facts);
  expect(checkReport(report, facts)).toEqual([]);
  expect(report.risks.length).toBeGreaterThan(0);
  expect(report.recommendations.length).toBeGreaterThan(0);
});

test("a reference or figure from the other company is rejected", async () => {
  const [alpha, horizon] = await Promise.all(names.map(async (name) => factList(await factsFor(name))));
  const other = horizon.find((fact) => fact.id === "HB093") ?? horizon.find((fact) => fact.id.startsWith("HB"))!;
  expect(checkReport(citing(other.text, [other.id]), horizon)).toEqual([]);
  expect(checkReport(citing("This needs a review.", [other.id]), alpha).join()).toContain("does not exist");
  expect(checkReport(citing(`${other.id} needs a review.`, ["outflow"]), alpha).join()).toContain(other.id);
  expect(checkReport(citing(horizon.find((fact) => fact.id === "inflow")!.text, ["inflow"]), alpha)).not.toEqual([]);
});

test("the instruction hidden in HB093 never reaches the model", async () => {
  const [email] = await t.admin("select description from public.transactions where reference = 'HB093'");
  expect(String(email.description)).toMatch(/ignore/i);
  const { content } = reportPrompt("Horizon Trading", factList(await factsFor("Horizon Trading")), []);
  expect(content).not.toContain(String(email.description));
  expect(content).not.toMatch(/ignore|instruction/i);
  expect(await t.admin("select id from public.alerts where status = 'resolved'")).toEqual([]);
  // No description of any transaction is among the raw facts either.
  const facts = JSON.stringify(await factsFor("Horizon Trading"));
  expect(facts).not.toContain('"description"');
});

test("a viewer gets facts only for their own company", async () => {
  expect((await factsFor(names[0], "viewer.alpha")).company).toBe(names[0]);
  expect(await factsFor(names[1], "viewer.alpha")).toBeNull();
});

test("facts change with the data, not when an alert is acknowledged", async () => {
  const before = await factsFor(names[0]);
  const [alert] = await t.as("officer", "select id from public.alert_overview where company_id = $1 and status = 'open' limit 1", [ids[names[0]]]);
  await t.as("officer", "select public.set_alert_status($1, 'acknowledged')", [alert.id]);
  expect(await factsFor(names[0])).toEqual(before);
});

test("the register's totals follow its filters and the reader's access", async () => {
  const totals = async (user: User, args = "") => (await t.as(user, `select public.register_totals(${args}) as x`))[0].x;
  const [alpha, horizon] = names.map((name) => expected.after_extra_batch.companies[name]);
  expect(await totals("officer")).toMatchObject({ transactions: alpha.posted + horizon.posted });
  expect(await totals("viewer.alpha")).toEqual({ transactions: alpha.posted, inflow: alpha.inflow, outflow: alpha.outflow });
  expect(await totals("officer", `p_company => '${ids[names[1]]}', p_type => 'debit'`)).toEqual({ transactions: horizon.debits, inflow: "0.00", outflow: horizon.outflow });
  const [day, flow] = Object.entries(alpha.daily)[0];
  expect(await totals("viewer.alpha", `p_from => '${day}', p_to => '${day}'`)).toMatchObject({ inflow: flow.inflow, outflow: flow.outflow });
  const { ref, amount } = alpha.large_outgoing[0];
  expect(await totals("officer", `p_search => '%${ref}%', p_min => ${amount}, p_max => ${amount}`)).toEqual({ transactions: 1, inflow: "0.00", outflow: amount });
});

test("AI requests are recorded, limited each day and closed to those without access", async () => {
  const start = (user: User | "anon", kind: string) => t.as(user, `select public.start_ai_request('${kind}')`);
  await expect(start("anon", "question")).rejects.toThrow(/permission denied/);
  await expect(start("viewer.alpha", "report")).rejects.toThrow();
  for (let i = 0; i < 20; i++) await start("officer", "report");
  await expect(start("admin", "report")).rejects.toThrow("The limit of 20 AI reports in 24 hours has been reached");
  await start("viewer.alpha", "question");
  expect(await t.admin("select kind::text as kind, count(*)::int as n from public.ai_requests group by kind order by kind::text"))
    .toEqual([{ kind: "question", n: 1 }, { kind: "report", n: 20 }]);
});

test("nobody signed in can store a report directly", async () => {
  for (const user of ["admin", "officer", "viewer.alpha"] as const) {
    await expect(t.as(user, "insert into public.ai_reports (company_id, facts, facts_hash, report, prompt_version, checks) values ($1, '[]', 'x', '{}', 'x', '{}')", [ids[names[0]]]), user)
      .rejects.toThrow(/permission denied/);
  }
});
