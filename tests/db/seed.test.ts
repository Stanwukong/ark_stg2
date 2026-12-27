import { expect, test } from "vitest";
import { createTestDb } from "./harness";

test("the seed matches Ark's registry and adds no transactions", async () => {
  const fresh = await createTestDb();
  expect(await fresh.admin(
    `select c.name, a.bank, a.suffix, a.opening_balance::text as opening, a.opening_on::text as opened,
       c.liquidity_floor::text as floor, c.large_transfer_limit::text as large
     from public.accounts a join public.companies c on c.id = a.company_id order by 1`)).toEqual([
    { name: "Alpha Commodities", bank: "Bank A", suffix: "1234", opening: "8000000.00", opened: "2026-12-21", floor: "2000000.00", large: "5000000.00" },
    { name: "Horizon Trading", bank: "Bank B", suffix: "5678", opening: "15000000.00", opened: "2026-12-21", floor: "5000000.00", large: "10000000.00" },
  ]);
  expect(await fresh.admin("select 1 from public.transactions")).toEqual([]);
  await fresh.db.close();
});
