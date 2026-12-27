import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";
import { expected, importFixture } from "./import-helpers";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  expect(await t.as("viewer.alpha", "select transactions, estimated_balance::text as balance from public.position_totals where company_id is null"))
    .toEqual([{ transactions: 0, balance: "8000000.00" }]);
  await importFixture(t, "transaction_alerts.mbox");
  await importFixture(t, "extra_batch.mbox");
});
afterAll(() => t.db.close());

const want = Object.values(expected.after_extra_batch.companies);
/** Adds amounts exactly, in kobo. */
const sum = (amounts: string[]) => {
  const kobo = amounts.reduce((total, amount) => total + BigInt(amount.replace(".", "")), BigInt(0));
  const digits = (kobo < 0 ? -kobo : kobo).toString().padStart(3, "0");
  return `${kobo < 0 ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

test("portfolio totals are the sum of the expected company figures", async () => {
  const [totals] = await t.as("officer", `select transactions, credits, debits, inflow::text as inflow, outflow::text as outflow, net::text as net,
    estimated_balance::text as balance, postings_below_floor as below from public.position_totals where company_id is null`);
  expect(totals).toEqual({
    transactions: want[0].posted + want[1].posted, credits: want[0].credits + want[1].credits, debits: want[0].debits + want[1].debits,
    inflow: sum(want.map((c) => c.inflow)), outflow: sum(want.map((c) => c.outflow)), net: sum(want.map((c) => c.net)),
    balance: sum(want.map((c) => c.estimated_closing)), below: want[0].postings_below_floor + want[1].postings_below_floor,
  });
});

test("portfolio days are the sum of the expected company days", async () => {
  const days = await t.as("officer", "select day::text as day, inflow::text as inflow, outflow::text as outflow from public.daily_totals where company_id is null order by day");
  const names = [...new Set(want.flatMap((c) => Object.keys(c.daily)))].sort();
  expect(days).toEqual(names.map((day) => ({
    day, inflow: sum(want.map((c) => c.daily[day]?.inflow ?? "0.00")), outflow: sum(want.map((c) => c.daily[day]?.outflow ?? "0.00")),
  })));
});

test("a viewer's portfolio is only their own company", async () => {
  const [totals] = await t.as("viewer.alpha", "select inflow::text as inflow, estimated_balance::text as balance from public.position_totals where company_id is null");
  const alpha = expected.after_extra_batch.companies["Alpha Commodities"];
  expect(totals).toEqual({ inflow: alpha.inflow, balance: alpha.estimated_closing });
  expect(await t.as("viewer.alpha", "select distinct company from public.transaction_register")).toEqual([{ company: "Alpha Commodities" }]);
  expect(await t.as("viewer.alpha", "select company from public.account_overview")).toEqual([{ company: "Alpha Commodities" }]);
});

test("the register holds each transaction once, with the number of emails behind it", async () => {
  const [row] = await t.as("officer", "select count(*)::int as n, count(distinct id)::int as ids, min(emails) as fewest, sum(emails)::int as emails from public.transaction_register");
  const [links] = await t.admin("select count(*)::int as n from public.transaction_emails");
  expect(row).toEqual({ n: want[0].posted + want[1].posted, ids: row.n, fewest: 1, emails: links.n });
});

test("each alert's transactions match its count", async () => {
  expect(await t.as("officer", `select a.id from public.alert_overview a left join public.alert_postings p on p.alert_id = a.id
    group by a.id, a.transactions having count(p.id) <> a.transactions`)).toEqual([]);
});
