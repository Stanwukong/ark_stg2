import { expect, test } from "vitest";
import { alertTitle, ruleText } from "../src/lib/alerts";
import { sortableTime } from "../src/lib/format";
import { csvLine, filterQuery, likePattern, parseFilters } from "../src/lib/register";

test("filters that make no sense are dropped, and the rest are kept", () => {
  expect(parseFilters({ q: " fuel ", company: "x", type: "refund", from: "2026-02-30", to: "2026-12-31", page: "-1" }))
    .toEqual({ q: "fuel", to: "2026-12-31", page: 1 });
  expect(parseFilters({ q: ["a", "b"] }).q).toBe("");
  expect(filterQuery({ q: "a&b", page: 1, type: "debit" })).toBe("q=a%26b&type=debit");
  expect(filterQuery(parseFilters({ page: "3" }))).toBe("page=3");
});

test("search treats wildcards as ordinary text", () => expect(likePattern("50%_a\\*")).toBe("%50\\%\\_a\\\\_%"));

test("CSV cells are quoted, and a formula from an email cannot run", () => {
  expect(csvLine(['say "hi", ok', null, 3, "-100.50"])).toBe('"say ""hi"", ok",,3,-100.50\r\n');
  for (const text of ["=1+1", "+1", "-1+cmd", "@sum", "\tx"]) expect(csvLine([text]), text).toBe(`'${text}\r\n`);
  expect(csvLine(['=HYPERLINK("x")'])).toBe(`"'=HYPERLINK(""x"")"\r\n`);
});

test("export times are Nigerian and sort as text", () => expect(sortableTime("2026-12-31T23:30:00Z")).toBe("2027-01-01 00:30"));

test("alerts explain themselves in words", () => {
  const low = { rule: "low_liquidity", measured_value: "555000.00", threshold_value: "2000000.00", counterparty: null } as const;
  expect(alertTitle(low)).toBe("Balance fell to ₦555,000");
  expect(ruleText(low)).toContain("floor of ₦2,000,000");
  expect(alertTitle({ rule: "failed_debit", measured_value: null, threshold_value: null, counterparty: null })).toBe("Failed debit, amount not given");
  expect(alertTitle({ rule: "counterparty_concentration", measured_value: "22.30", threshold_value: "20.00", counterparty: "XYZ Suppliers" }))
    .toBe("22.3% of money paid out went to XYZ Suppliers");
});
