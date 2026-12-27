import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { prepareImport } from "../../src/lib/ingest";
import type { TestDb, User } from "./harness";

const fixtures = join(import.meta.dirname, "..", "..", "fixtures");
export const fixture = (name: string) => readFileSync(join(fixtures, name));

export type Expected = {
  emails: number; outcomes: Record<string, number>; not_posted: Record<string, string[]>;
  companies: Record<string, Record<string, unknown> & { daily: Record<string, { inflow: string; outflow: string }> }>;
};
export const expected = JSON.parse(fixture("expected_results.json").toString()) as Record<"supplied_dataset" | "after_extra_batch", Expected>;

export async function importBytes(t: TestDb, name: string, bytes: Uint8Array, user: User = "officer") {
  const input = await prepareImport(name, bytes);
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

export async function companyTotals(t: TestDb) {
  const rows = await t.admin(
    `select c.name, count(*)::int as posted, count(*) filter (where type = 'credit')::int as credits,
       count(*) filter (where type = 'debit')::int as debits,
       sum(amount) filter (where type = 'credit')::text as inflow, sum(amount) filter (where type = 'debit')::text as outflow,
       count(reported_balance)::int as reported_balances
     from public.transactions t join public.companies c on c.id = t.company_id group by 1`);
  return Object.fromEntries(rows.map(({ name, ...rest }) => [name, rest]));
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
export async function checkTotals(t: TestDb, want: Expected) {
  const totals = await companyTotals(t);
  for (const [company, figures] of Object.entries(want.companies)) {
    const { posted, credits, debits, inflow, outflow, reported_balances } = figures;
    expect(totals[company], company).toEqual({ posted, credits, debits, inflow, outflow, reported_balances });
  }
}
