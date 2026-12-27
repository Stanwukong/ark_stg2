import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestDb, type TestDb } from "./harness";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.db.close());

test("queries run as the chosen user, without the owner's rights", async () => {
  const [officer] = await t.admin("select id from auth.users where email = 'officer@monitoring.example'");
  expect(await t.as("officer", "select auth.uid() as id, current_user::text as role")).toEqual([
    { id: officer.id, role: "authenticated" },
  ]);
  expect(await t.as("anon", "select auth.uid() as id, current_user::text as role")).toEqual([{ id: null, role: "anon" }]);
});
