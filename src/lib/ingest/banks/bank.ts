import type { BankFields } from "../types";

/** What a bank's own file provides. To add a bank, write one of these and list it in index.ts. */
export type Bank = {
  name: string; // as in the accounts table
  domain: string; // the exact sender domain
  /** Label at the start of a line, for each field. */
  labels: { field: keyof BankFields; label: RegExp; implies?: "CREDIT" | "DEBIT" }[];
  parseDate: (text: string) => string | null;
  subjectType: (subject: string) => "CREDIT" | "DEBIT" | null;
};

/** Reads "Label: value" lines. A label that appears twice with different values is ambiguous. */
export function readFields(bank: Bank, text: string) {
  const fields: BankFields = {};
  const ambiguous = new Set<string>();
  const other: string[] = [];
  const set = (field: keyof BankFields, value: string) => {
    if (fields[field] !== undefined && fields[field] !== value) ambiguous.add(field);
    else fields[field] = value;
  };
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*([^:]{1,40}?)\s*:\s*(.*?)\s*$/);
    const known = match && bank.labels.find(({ label }) => label.test(match[1]));
    if (!known) { other.push(line); continue; }
    set(known.field, match[2]);
    if (known.implies) set("type", known.implies);
  }
  return { fields, ambiguous: [...ambiguous], other: other.join("\n") };
}
