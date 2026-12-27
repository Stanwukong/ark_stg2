// Fixed rules, so the same description always gives the same answer. The first match wins.
const rules: [category: string, pattern: RegExp][] = [
  ["Logistics", /\b(haulage|freight|transport|delivery|logistics|loading)\b/i],
  ["Warehousing", /\b(warehouse|depot|storage)\b/i],
  ["Fees and charges", /\b(fees?|charges?)\b/i],
  ["Fuel", /\b(fuel|diesel|petrol)\b/i],
  ["Utilities and maintenance", /\b(utility|utilities|maintenance|electricity)\b/i],
  ["Packaging", /\bpackaging\b/i],
];
const purchases = /\b(suppliers?|vendors?|purchas(e|ing)|restock|inventory|stock|seed)\b/i;
const sales = /\b(sales?|customers?|buyers?|distributors?|retail|wholesale|exports?|trade|trading|merchants?)\b/i;

export const categories = [...rules.map(([category]) => category), "Purchases and suppliers", "Sales and customers", "Uncategorised"];

/** A company name has every word capitalised and ends like one. "Trade supplier" and "Diesel purchase" do not. */
const companyName = /^(?:[A-Z][A-Za-z&'.-]*\s+)+(?:Ltd|Limited|Plc|PLC|Merchants|Partners|Distributors|Buyers|Suppliers|Trading)\.?$/;

export function describe(description: string | null, type: "credit" | "debit" | null) {
  const party = (description ?? "").replace(/^transfer (?:to|from)\s+/i, "").trim();
  const category = rules.find(([, pattern]) => pattern.test(party))?.[0]
    ?? (type === "debit" && purchases.test(party) ? "Purchases and suppliers" : null)
    ?? (type === "credit" && sales.test(party) ? "Sales and customers" : null)
    ?? "Uncategorised";
  return { category, counterparty: companyName.test(party) ? party : null };
}
