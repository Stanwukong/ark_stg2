import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { checkReport, claims, type Report } from "../src/lib/ai/check";
import type { Fact } from "../src/lib/ai/facts";
import { questionPrompt, questionSchema, toFilters, type QuestionAnswer } from "../src/lib/ai/question";
import { plainReport, reportPrompt, writeReport, type Prompt } from "../src/lib/ai/report";

const facts: Fact[] = [
  { id: "outflow", text: "Total outflow was ₦79,645,000 from 52 debits." },
  { id: "day-2026-12-24", text: "24 Dec 2026: inflow ₦0, outflow ₦2,500,000, net -₦2,500,000, so more left than arrived, from 3 transactions." },
  { id: "TXN002", text: "TXN002: debit of ₦2,500,000 on 24 Dec 2026, 09:30, Rent. The estimated balance after it was ₦5,500,000." },
];
const report = (text: string, cited: string[]): Report =>
  ({ summary: [{ text, facts: cited }], unusual_activity: [], risks: [], cash_flow: [], recommendations: [] });
const problems = (text: string, cited: string[]) => checkReport(report(text, cited), facts).join("\n");

describe("the check on a report", () => {
  test.each([
    ["Outflow reached ₦79,645,000 across 52 debits.", ["outflow"]],
    ["TXN002 took NGN 2,500,000.00 out on December 24, 2026 at 09:30.", ["TXN002"]],
    ["On 24 December three transactions took ₦2,500,000 more out than came in.", ["day-2026-12-24"]],
    ["Ask the company about its rent.", ["TXN002"]],
  ])("accepts %s", (text, cited) => expect(problems(text, cited)).toBe(""));

  test.each([
    ["an invented fact", "Outflow was high.", ["TXN999"], "does not exist"],
    ["an invented reference in the text", "TXN999 needs a review.", ["TXN002"], "TXN999"],
    ["a wrong amount", "Outflow was ₦79,645,001.", ["outflow"], "79645001"],
    ["a rounded amount", "Outflow was ₦79.6 million.", ["outflow"], "79.6"],
    ["an amount in words after a number", "Outflow was 79 million naira.", ["outflow"], "79 million"],
    ["a wrong count", "There were 53 debits.", ["outflow"], "53"],
    ["a wrong count in words", "There were four transactions.", ["day-2026-12-24"], "number 4"],
    ["a wrong date", "Rent was paid on 25 December.", ["TXN002"], "25 dec"],
    ["a wrong time", "Rent was paid at 10:30.", ["TXN002"], "10:30"],
    ["a percentage nobody supplied", "That is 3% of outflow.", ["outflow"], "percent 3"],
    ["a count passed off as money", "Outflow was ₦52.", ["outflow"], "money 52"],
    ["a true figure from a fact it does not name", "Outflow was ₦79,645,000.", ["TXN002"], "79645000"],
    ["a point with no facts", "All is well.", [], "names no fact"],
  ])("rejects %s", (_, text, cited, reason) => expect(problems(text, cited)).toContain(reason));

  test("rejects an empty summary", () => expect(checkReport({ ...report("x", ["outflow"]), summary: [] }, facts)).toContain("summary is empty."));

  test("reads lists of dates and leaves plain words alone", () => {
    expect([...claims("From 24 to 26 December 2026")].sort()).toEqual(["date 24 dec", "date 26 dec", "year 2026"]);
    expect([...claims("One payment may need a second look")]).toEqual([]);
  });
});

describe("writing a report", () => {
  // Found in review: the example amount in the prompt was once a company's real balance.
  test("the prompt's own text contains no figure from the expected results", () => {
    const results = readFileSync(join(import.meta.dirname, "..", "fixtures", "expected_results.json"), "utf8");
    const examples = reportPrompt("Alpha", [], []).system.match(/₦[\d,]+/g) ?? [];
    expect(examples).not.toEqual([]);
    for (const amount of examples) expect(results).not.toContain(`"${amount.replace(/[₦,]/g, "")}.00"`);
  });

  const good = report("Outflow was ₦79,645,000.", ["outflow"]), bad = report("Outflow was ₦1.", ["outflow"]);
  const model = (...answers: (Report | Error)[]) => {
    const prompts: Prompt[] = [];
    return { prompts, ask: async (prompt: Prompt) => {
      prompts.push(prompt);
      const answer = answers[prompts.length - 1];
      if (answer instanceof Error) throw answer;
      return { output: answer, model: "test-model" };
    } };
  };

  test("a report that fails is asked for once more, with the reasons", async () => {
    const { ask, prompts } = model(bad, good);
    const written = await writeReport("Alpha", facts, ask);
    expect(written).toMatchObject({ report: good, model: "test-model", checks: { passed: true } });
    expect(prompts[0].content).not.toContain("rejected");
    expect(prompts[1].content).toContain("money 1");
  });

  test.each([["two failed checks", [bad, bad], 2], ["a service that is down", [new Error("503")], 1]] as const)(
    "%s gives a summary written by code", async (_, answers, calls) => {
      const { ask, prompts } = model(...answers);
      const written = await writeReport("Alpha", facts, ask);
      expect(prompts).toHaveLength(calls);
      expect(written).toMatchObject({ report: plainReport(facts), model: null, checks: { passed: false } });
    });
});

describe("questions", () => {
  const companies = [{ id: "0b0f7f57-1b1c-4c0e-9d5e-0d3d8f1c2a11", name: "Alpha Commodities" }];
  const answer: QuestionAnswer = { can_answer: true, company: "Alpha Commodities", type: "debit", category: "any", search: "", from: "2026-12-27", to: "",
    smallest: "5000000", largest: "", order: "largest" };

  test("a valid form becomes register filters", () => expect(toFilters(answer, companies))
    .toEqual({ q: "", company: companies[0].id, type: "debit", from: "2026-12-27", min: "5000000", sort: "largest", page: 1 }));

  test.each([
    ["it cannot be answered", { can_answer: false }], ["a date does not exist", { from: "2026-02-30" }], ["an amount is not a number", { smallest: "5m" }],
    ["the company is not one the reader can see", { company: "Horizon Trading" }], ["the search is too long", { search: "x".repeat(101) }],
    ["nothing was chosen", { company: "any", type: "any", from: "", smallest: "", order: "newest" }],
  ] as const)("refuses when %s", (_, change) => expect(toFilters({ ...answer, ...change }, companies)).toBeNull());

  test("the form allows only the reader's companies, and the prompt carries no transactions", () => {
    expect(questionSchema(["Alpha Commodities"]).safeParse({ ...answer, company: "Horizon Trading" }).success).toBe(false);
    expect(questionPrompt("Fuel?", "27 Dec 2026", "31 Dec 2026").content).toBe("<question>Fuel?</question>");
  });
});
