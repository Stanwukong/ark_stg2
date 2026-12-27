import { naira, number } from "./format";

export const alertRules = ["low_liquidity", "large_outgoing", "failed_debit", "net_outflow", "counterparty_concentration"] as const;
export type AlertRule = (typeof alertRules)[number];
export const alertStatuses = ["open", "acknowledged", "resolved", "cleared"] as const;
export type AlertStatus = (typeof alertStatuses)[number];

export const ruleLabel: Record<AlertRule, string> = {
  low_liquidity: "Low balance", large_outgoing: "Large payment", failed_debit: "Failed debit",
  net_outflow: "Net outflow", counterparty_concentration: "Payments to one counterparty",
};

type Facts = { rule: AlertRule; measured_value: string | null; threshold_value: string | null; counterparty: string | null };
const plain = (value: string | null) => number(Number(value ?? 0)); // days and percentages only

/** What happened, in one line. */
export function alertTitle({ rule, measured_value: value, counterparty }: Facts): string {
  switch (rule) {
    case "low_liquidity": return `Balance fell to ${naira(value ?? "0")}`;
    case "large_outgoing": return `Payment of ${naira(value ?? "0")}${counterparty ? ` to ${counterparty}` : ""}`;
    case "failed_debit": return value ? `Failed debit of ${naira(value)}` : "Failed debit, amount not given";
    case "net_outflow": return `${plain(value)} days of net outflow in a row`;
    case "counterparty_concentration": return `${plain(value)}% of money paid out went to ${counterparty ?? "one counterparty"}`;
  }
}

/** Why it was raised, using the limit that applied at the last recalculation. */
export function ruleText({ rule, threshold_value: limit }: Facts): string {
  switch (rule) {
    case "low_liquidity": return `The estimated balance was below the company's floor of ${naira(limit ?? "0")}. One alert covers the whole period below it.`;
    case "large_outgoing": return `A single debit was above the company's limit of ${naira(limit ?? "0")}.`;
    case "failed_debit": return "The bank reported a debit that did not go through. Every failed attempt raises an alert. It does not change the balance.";
    case "net_outflow": return `More money left than arrived on at least ${plain(limit)} days in a row.`;
    case "counterparty_concentration": return `One named counterparty received more than ${plain(limit)}% of all money paid out. Only payments that name a company are counted towards it.`;
  }
}
