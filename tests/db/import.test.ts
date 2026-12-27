import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { createTemplate, type TestDb } from "./harness";
import { fixture, importBytes, importFixture } from "./import-helpers";

let template: Awaited<ReturnType<typeof createTemplate>>;
let t: TestDb;
beforeAll(async () => {
  template = await createTemplate();
});
afterAll(() => template.close());
beforeEach(async () => {
  t = await template.copy();
});
afterEach(() => t.db.close());

const alert = (reference: string, lines: Record<string, string> = {}) => {
  const values = { Account: "******1234", "Transaction Type": "DEBIT", Amount: "NGN 100.00", "Transaction Date": "31-Dec-2026 17:00 WAT", Narration: "Transfer to Packaging", Reference: reference, ...lines };
  const body = Object.entries(values).map(([label, value]) => `${label}: ${value}`).join("\n");
  return `From MAILER-DAEMON Thu Dec 31 21:00:00 2026\nFrom: Bank A Alerts <alerts@bank-a.example>\nMessage-ID: <${reference}-${JSON.stringify(lines).length}@test.example>\nContent-Type: text/plain; charset="utf-8"\n\n${body}\n\n`;
};
const send = (text: string) => importBytes(t, "test.mbox", Buffer.from(text));

test("an import that fails part way leaves nothing behind", async () => {
  const good = { email: { fingerprint: "a".repeat(64), source: "x", body: "x" }, extraction: { bank: "Bank A", suffix: "1234", reference: "GOOD1", type: "debit", amount: "1.00", occurred_at: "2026-12-31T10:00+01" } };
  const bad = { email: { ...good.email, fingerprint: "b".repeat(64) }, extraction: { ...good.extraction, reference: "BAD1", amount: "1.005" } };
  const run = (emails: unknown[]) => t.as("officer", "select public.import_emails('x.mbox', 'mbox', repeat('0', 64), $1)", [JSON.stringify(emails)]);
  await expect(run([good, bad])).rejects.toThrow(/more than two decimal places/);
  for (const table of ["import_batches", "raw_emails", "extraction_outcomes", "transactions"]) {
    expect(await t.admin(`select 1 from public.${table}`), table).toEqual([]);
  }
  await run([good]);
  expect(await t.admin("select 1 from public.transactions")).toHaveLength(1);
});

test("a transaction dated before the opening balance is held, and one on the day is posted", async () => {
  await send(alert("EARLY", { "Transaction Date": "20-Dec-2026 23:59 WAT" }) + alert("ONTIME", { "Transaction Date": "21-Dec-2026 00:00 WAT" }));
  expect(await t.admin("select reference, outcome::text as outcome from public.extraction_outcomes order by position")).toEqual([
    { reference: "EARLY", outcome: "needs_review" }, { reference: "ONTIME", outcome: "posted" }]);
});

test("an email held for an unknown account posts when imported again after the account exists", async () => {
  const file = alert("LATER1", { Account: "******4321" });
  await send(file);
  expect(await t.admin("select reason from public.review_queue")).toEqual([{ reason: "No account ending 4321 is registered at Bank A." }]);
  await t.admin("insert into public.accounts (company_id, bank, suffix, opening_balance, opening_on) select id, 'Bank A', '4321', 0, '2026-12-21' from public.companies limit 1");
  await send(file);
  expect(await t.admin("select reference from public.transactions")).toEqual([{ reference: "LATER1" }]);
  expect(await t.admin("select 1 from public.review_queue")).toEqual([]);
});

test("the same reference at another bank is a different transaction", async () => {
  await send(alert("SAME01"));
  await t.as("officer", "select public.import_emails('x.mbox', 'mbox', repeat('0', 64), $1)", [JSON.stringify([
    { email: { fingerprint: "c".repeat(64), source: "x", body: "x" }, extraction: { bank: "Bank B", suffix: "5678", reference: "SAME01", type: "debit", amount: "100.00", occurred_at: "2026-12-31T17:00+01" } }])]);
  expect(await t.admin("select 1 from public.transactions where reference = 'SAME01'")).toHaveLength(2);
});

test("only staff can import or close a review item, and closing needs a note", async () => {
  await expect(importBytes(t, "extra_batch.mbox", fixture("extra_batch.mbox"), "viewer.alpha")).rejects.toThrow(/Only an administrator or officer/);
  await importFixture(t, "extra_batch.mbox");
  const [{ email_id }] = await t.as("officer", "select email_id from public.review_queue where outcome = 'invalid_date'");
  const close = "select public.close_review($1, $2)";
  await expect(t.as("viewer.horizon", close, [email_id, "x"])).rejects.toThrow(/Only an administrator or officer/);
  await expect(t.as("officer", close, [email_id, " "])).rejects.toThrow(/Write a note/);
  await t.as("officer", close, [email_id, "Asked the bank to resend"]);
  await expect(t.as("officer", close, [email_id, "again"])).rejects.toThrow(/not waiting for review/);
  const [row] = await t.as("officer", "select note from public.review_queue where email_id = $1", [email_id]);
  expect(row.note).toBe("Asked the bank to resend");
  const [posted] = await t.admin("select email_id from public.transaction_emails limit 1");
  await expect(t.as("officer", close, [posted.email_id, "x"])).rejects.toThrow(/not waiting for review/);
  expect(await t.as("viewer.alpha", "select 1 from public.review_queue")).toEqual([]);
});
