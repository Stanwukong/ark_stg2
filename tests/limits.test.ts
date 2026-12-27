import { expect, test } from "vitest";
import { limitsForm } from "../src/lib/limits";

const valid = {
  company_id: "11111111-1111-4111-8111-111111111111", liquidity_floor: "2,000,000.50", large_transfer_limit: "9999999999999999.99",
  net_outflow_days: "3", concentration_limit_pct: "12.5",
};
const accepts = (change: Partial<typeof valid>) => limitsForm.safeParse({ ...valid, ...change }).success;

test("amounts stay exact text, and commas are removed", () => {
  expect(limitsForm.parse(valid)).toMatchObject({
    liquidity_floor: "2000000.50", large_transfer_limit: "9999999999999999.99", net_outflow_days: 3, concentration_limit_pct: "12.5",
  });
});

test("unclear or impossible limits are refused", () => {
  for (const liquidity_floor of ["", "2,00,000", "2.000.000", "-1", "1e6", "2000000.505", "2m"]) expect(accepts({ liquidity_floor }), liquidity_floor).toBe(false);
  expect(accepts({ liquidity_floor: "0" })).toBe(true);
  expect(accepts({ large_transfer_limit: "0.00" })).toBe(false);
  for (const net_outflow_days of ["1", "32", "2.5", ""]) expect(accepts({ net_outflow_days }), net_outflow_days).toBe(false);
  for (const concentration_limit_pct of ["0", "100.01", "20%"]) expect(accepts({ concentration_limit_pct }), concentration_limit_pct).toBe(false);
  expect(accepts({ concentration_limit_pct: "100" })).toBe(true);
});
