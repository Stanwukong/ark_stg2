import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { createTemplate, type TestDb } from "./harness";
import { checkTotals, expected, importFixture, outcomes } from "./import-helpers";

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

test("importing the CSV after the mbox adds no transactions, emails or review items", async () => {
  await importFixture(t, "transaction_alerts.mbox");
  const count = () => t.admin(`select (select count(*) from public.transactions)::int as transactions,
    (select count(*) from public.raw_emails)::int as emails, (select count(*) from public.review_queue)::int as held`);
  const before = await count();
  expect(before).toEqual([{ transactions: 182, emails: 195, held: 4 }]);
  const again = await importFixture(t, "transaction_alerts_raw.csv");
  expect(await count()).toEqual(before);
  expect((await outcomes(t, [again])).counts).toEqual(
    { duplicate: 193, non_transaction: 2, missing_or_invalid_amount: 2, unknown_sender_or_account: 2, failed: 1 });
  await checkTotals(t, expected.supplied_dataset);
});

test("every transaction links to every email that reported it", async () => {
  await importFixture(t, "transaction_alerts.mbox");
  expect(await t.admin("select 1 from public.transactions t where not exists (select 1 from public.transaction_emails where transaction_id = t.id)")).toEqual([]);
  const rows = await t.admin(
    `select t.reference, array_agg(e.message_id order by e.message_id) as emails from public.transactions t
     join public.transaction_emails te on te.transaction_id = t.id join public.raw_emails e on e.id = te.email_id
     group by 1 having count(*) > 1 order by 1`);
  // The five exact repeats are one email each, so only resends and forwards add a second source.
  expect(rows.map((row) => row.reference)).toEqual(["HB008", "HB057", "HB067", "TXN039", "TXN072", "TXN083"]);
  expect(rows.find((row) => row.reference === "TXN072")?.emails).toEqual(["<forward-txn072@synthetic.example>", "<txn072@synthetic.example>"]);
});

test("a conflict changes nothing and says what differs", async () => {
  await importFixture(t, "transaction_alerts.mbox");
  const read = "select t.*, (select count(*) from public.transaction_emails where transaction_id = t.id)::int as emails from public.transactions t where reference = 'TXN090'";
  const before = await t.admin(read);
  await importFixture(t, "extra_batch.mbox");
  expect(await t.admin(read)).toEqual(before);
  const [held] = await t.admin("select reason from public.review_queue where outcome = 'conflicting_reference'");
  expect(held.reason).toMatch(/^TXN090 is already posted with different details: amount NGN 1,950,000\.00, posted as NGN [\d,.]+\.$/);
});
