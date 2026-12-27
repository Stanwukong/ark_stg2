import { afterEach, beforeEach, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";
import { checkResults, expected, importFixture } from "./import-helpers";

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});
afterEach(() => t.db.close());

test("transaction_alerts_raw.csv matches the expected results, then again after the extra batch", async () => {
  const first = await importFixture(t, "transaction_alerts_raw.csv");
  await checkResults(t, [first], expected.supplied_dataset);
  const second = await importFixture(t, "extra_batch.mbox");
  await checkResults(t, [first, second], expected.after_extra_batch);
});
