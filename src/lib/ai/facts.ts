import { alertTitle, ruleText, type AlertRule } from "../alerts";
import { day, moment, naira, number } from "../format";

/** What `company_facts` returns. Amounts are text. */
export type CompanyFacts = {
  company: string;
  limits: { liquidity_floor: string; large_transfer_limit: string };
  totals: {
    transactions: number; credits: number; debits: number; inflow: string; outflow: string; net: string; estimated_balance: string;
    reported_balances: number; balance_mismatches: number; postings_below_floor: number; low_periods: number; days: number; outflow_days: number;
    first_day: string | null; last_day: string | null;
  };
  accounts: {
    bank: string; suffix: string; opening_balance: string; estimated_balance: string; below_floor: boolean; reported_balance: string | null;
    reported_at: string | null; lowest_balance: string | null; lowest_reference: string | null;
  }[];
  days: { day: string; inflow: string; outflow: string; net: string; transactions: number }[];
  alerts: {
    id: string; rule: AlertRule; measured_value: string | null; threshold_value: string | null; counterparty: string | null;
    starts_at: string; ends_at: string | null; transactions: number; references: string[];
  }[];
  counterparties: { name: string; type: "credit" | "debit"; total: string; share: string; payments: number }[];
  categories: { category: string; type: "credit" | "debit"; total: string; share: string; payments: number }[];
  transactions: {
    id: string; reference: string; type: "credit" | "debit"; amount: string; occurred_at: string; category: string;
    counterparty: string | null; estimated_balance: string;
  }[];
};

/** One checkable statement. The model cites the ID, and the reader sees the text. */
export type Fact = { id: string; text: string; href?: string };

const percent = (value: string) => `${number(Number(value))}%`;
const flow = (net: string) => (net.startsWith("-") ? `${naira(net)}, so more left than arrived` : `${naira(net)}, so at least as much arrived as left`);
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const count = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

/** Turns the database's facts into short sentences. No figure is worked out here. */
export function factList(facts: CompanyFacts): Fact[] {
  const { totals, limits } = facts;
  const list: Fact[] = [
    { id: "inflow", text: `Total inflow was ${naira(totals.inflow)} from ${count(totals.credits, "credit")}.` },
    { id: "outflow", text: `Total outflow was ${naira(totals.outflow)} from ${count(totals.debits, "debit")}.` },
    { id: "net", text: `Net cash flow was ${flow(totals.net)}.` },
    { id: "balance", text: `The estimated balance is ${naira(totals.estimated_balance)}. The floor is ${naira(limits.liquidity_floor)}.` },
    { id: "low-balance", text: `The balance was below the floor of ${naira(limits.liquidity_floor)} after ${count(totals.postings_below_floor, "transaction")}, in ${count(totals.low_periods, "separate period")}.` },
    { id: "period", text: `The data covers ${count(totals.transactions, "transaction")} on ${count(totals.days, "day")}, from ${day(totals.first_day)} to ${day(totals.last_day)}.` },
    { id: "outflow-days", text: `More money left than arrived on ${number(totals.outflow_days)} of ${count(totals.days, "day")}.` },
    { id: "bank-check", text: `${number(totals.balance_mismatches)} of ${count(totals.reported_balances, "balance")} reported by the bank ${totals.balance_mismatches === 1 ? "differs" : "differ"} from the estimate.` },
    { id: "large-limit", text: `A debit above ${naira(limits.large_transfer_limit)} counts as a large payment.` },
  ];
  for (const a of facts.accounts) {
    const name = `${a.bank} account ending ${a.suffix}`;
    list.push({ id: `account-${slug(`${a.bank}-${a.suffix}`)}`, text: `${name}: opening balance ${naira(a.opening_balance)}, estimated balance ${naira(a.estimated_balance)}, which is ${a.below_floor ? "below" : "not below"} the floor.${
      a.lowest_balance ? ` The lowest estimated balance was ${naira(a.lowest_balance)}, after ${a.lowest_reference}.` : ""}${
      a.reported_balance ? ` The bank last reported ${naira(a.reported_balance)} on ${moment(a.reported_at)}.` : ""}` });
  }
  for (const d of facts.days) {
    list.push({ id: `day-${d.day}`, text: `${day(d.day)}: inflow ${naira(d.inflow)}, outflow ${naira(d.outflow)}, net ${flow(d.net)}, from ${count(d.transactions, "transaction")}.` });
  }
  facts.alerts.forEach((a, i) => {
    const when = a.rule === "counterparty_concentration" || a.rule === "large_outgoing" || a.rule === "failed_debit" ? `Date: ${moment(a.starts_at)}.`
      : `From ${moment(a.starts_at)} ${a.ends_at ? `until ${moment(a.ends_at)}` : "and not over yet"}.`;
    const linked = a.references.length === 0 ? "" : a.transactions > a.references.length
      ? ` ${count(a.transactions, "transaction")}, starting with ${a.references.join(", ")}.` : ` ${count(a.transactions, "transaction")}: ${a.references.join(", ")}.`;
    list.push({ id: `alert-${i + 1}`, href: `/alerts/${a.id}`, text: `${alertTitle(a)}. ${ruleText(a)} ${when}${linked}` });
  });
  for (const p of facts.counterparties) {
    list.push({ id: `${p.type === "debit" ? "paid-to" : "received-from"}-${slug(p.name)}`,
      text: `${naira(p.total)} ${p.type === "debit" ? "was paid to" : "was received from"} ${p.name} in ${count(p.payments, "transaction")}, ${percent(p.share)} of total ${p.type === "debit" ? "outflow" : "inflow"}.` });
  }
  for (const c of facts.categories) {
    list.push({ id: `${c.type === "debit" ? "spent-on" : "income-from"}-${slug(c.category)}`,
      text: `${c.category}: ${naira(c.total)} ${c.type === "debit" ? "out" : "in"} over ${count(c.payments, "transaction")}, ${percent(c.share)} of total ${c.type === "debit" ? "outflow" : "inflow"}.` });
  }
  for (const t of facts.transactions) {
    list.push({ id: t.reference, href: `/transactions/${t.id}`, text: `${t.reference}: ${t.type} of ${naira(t.amount)} on ${moment(t.occurred_at)}, ${t.category}${
      t.counterparty ? `, ${t.counterparty}` : ""}. The estimated balance after it was ${naira(t.estimated_balance)}.` });
  }
  return [...new Map(list.map((fact) => [fact.id, fact])).values()];
}
