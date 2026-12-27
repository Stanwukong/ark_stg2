import { expect, test } from "vitest";
import { label, moment, naira } from "../src/lib/format";

test("naira keeps kobo and never rounds", () => {
  expect(naira("2655000.00")).toBe("₦2,655,000");
  expect(naira("80300000.50")).toBe("₦80,300,000.50");
  expect(naira("-10020000.01")).toBe("-₦10,020,000.01");
  expect(naira("9999999999999999.99")).toBe("₦9,999,999,999,999,999.99");
});

test("times are shown in Nigeria", () => {
  expect(moment("2026-12-31T23:30:00Z")).toContain("1 Jan 2027");
  expect(moment(null)).toBe("Not known");
});

test("codes become words", () => expect(label("low_liquidity")).toBe("Low liquidity"));
