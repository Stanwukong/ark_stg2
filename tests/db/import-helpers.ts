import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { prepareImport } from "../../src/lib/ingest";
import type { TestDb, User } from "./harness";

const fixtures = join(import.meta.dirname, "..", "..", "fixtures");
export const fixture = (name: string) => readFileSync(join(fixtures, name));

type Figure = { ref: string; balance: string };
export type Expected = {
  emails: number; outcomes: Record<string, number>; not_posted: Record<string, string[]>;
  companies: Record<string, {
    opening: string; posted: number; credits: number; debits: number; inflow: string; outflow: string; net: string; estimated_closing: string;
    lowest: Figure; below_floor_now: boolean; postings_below_floor: number; postings_below_floor_refs: string[]; low_liquidity_episodes: Figure[];
    large_outgoing: { ref: string; amount: string }[]; reported_balances: number; last_reported: Figure;
    balance_mismatches: { ref: string; reported: string; estimated: string }[]; daily: Record<string, { inflow: string; outflow: string; close: string }>;
  }>;
};
export const expected = JSON.parse(fixture("expected_results.json").toString()) as Record<"supplied_dataset" | "after_extra_batch", Expected>;

export async function importBytes(t: TestDb, name: string, bytes: Uint8Array, user: User = "officer", only?: (position: number) => boolean) {
  const input = await prepareImport(name, bytes);
  if (only) input.p_emails = input.p_emails.filter((_, i) => only(i));
  const [row] = await t.as(user, "select public.import_emails($1, $2, $3, $4) as id",
    [input.p_file_name, input.p_format, input.p_file_sha256, JSON.stringify(input.p_emails)]);
  return row.id as string;
}
export const importFixture = (t: TestDb, name: string) => importBytes(t, name, fixture(name));

/** Outcomes across the given imports, in the shape of the expected results. */
export async function outcomes(t: TestDb, batches: string[]) {
  const rows = await t.admin(
    `select o.outcome::text as outcome, o.reference, e.message_id, e.body from public.extraction_outcomes o
     join public.raw_emails e on e.id = o.email_id where o.batch_id = any($1)`, [batches]);
  const counts: Record<string, number> = {};
  const notPosted: Record<string, { reference: string | null; message_id: string; body: string }[]> = {};
  for (const { outcome, ...email } of rows as { outcome: string; reference: string | null; message_id: string; body: string }[]) {
    counts[outcome] = (counts[outcome] ?? 0) + 1;
    if (outcome !== "posted") (notPosted[outcome] ??= []).push(email);
  }
  return { emails: rows.length, counts, notPosted };
}

export async function checkResults(t: TestDb, batches: string[], want: Expected) {
  const got = await outcomes(t, batches);
  expect(got.emails).toBe(want.emails);
  expect(got.counts).toEqual(want.outcomes);
  // The fixture names an email by its message ID or by the reference printed in it. The app reads no
  // reference from an unknown sender, so look in the body too.
  for (const [outcome, names] of Object.entries(want.not_posted)) {
    const left = [...got.notPosted[outcome]];
    for (const name of names) {
      const at = left.findIndex((email) => email.reference === name || email.message_id === name || email.body.includes(name));
      expect(at, `${outcome} ${name}`).toBeGreaterThanOrEqual(0);
      left.splice(at, 1);
    }
    expect(left, outcome).toEqual([]);
  }
  await checkTotals(t, want);
}
/** Every figure the expected results give for a company, read from the views and alerts the app uses. */
async function companyFigures(t: TestDb, name: string) {
  const [p] = await t.admin(
    `select p.account_id, p.opening_balance::text as opening, p.transactions as posted, p.credits, p.debits, p.inflow::text as inflow,
       p.outflow::text as outflow, p.net::text as net, p.estimated_balance::text as estimated_closing,
       json_build_object('ref', p.lowest_reference, 'balance', p.lowest_balance::text) as lowest,
       p.estimated_balance < c.liquidity_floor as below_floor_now, p.postings_below_floor, p.reported_balances,
       json_build_object('ref', p.reported_reference, 'balance', p.reported_balance::text) as last_reported
     from public.account_positions p join public.companies c on c.id = p.company_id where c.name = $1`, [name]);
  const { account_id, ...figures } = p;
  const ledger = await t.admin(
    `select reference as ref, below_floor, reported_balance::text as reported, estimated_balance::text as estimated, balance_difference <> 0 as differs
     from public.account_ledger where account_id = $1 order by position`, [account_id]);
  const alerts = (rule: string) => t.admin(
    `select l.reference as ref, l.amount::text as amount, l.estimated_balance::text as balance from public.alerts a
     join public.account_ledger l on l.transaction_id = a.trigger_transaction_id
     where a.account_id = $1 and a.rule::text = $2 and a.status <> 'cleared' order by l.position`, [account_id, rule]);
  const daily = await t.admin(
    "select day::text as day, inflow::text as inflow, outflow::text as outflow, closing_balance::text as close from public.daily_cash_flow where account_id = $1 order by day", [account_id]);
  return {
    ...figures,
    postings_below_floor_refs: ledger.filter((row) => row.below_floor).map((row) => row.ref),
    low_liquidity_episodes: (await alerts("low_liquidity")).map(({ ref, balance }) => ({ ref, balance })),
    large_outgoing: (await alerts("large_outgoing")).map(({ ref, amount }) => ({ ref, amount })),
    balance_mismatches: ledger.filter((row) => row.differs).map(({ ref, reported, estimated }) => ({ ref, reported, estimated })),
    daily: Object.fromEntries(daily.map(({ day, inflow, outflow, close }) => [day, { inflow, outflow, close }])),
  };
}

export async function checkTotals(t: TestDb, want: Expected) {
  for (const [name, figures] of Object.entries(want.companies)) expect(await companyFigures(t, name), name).toEqual(figures);
}
