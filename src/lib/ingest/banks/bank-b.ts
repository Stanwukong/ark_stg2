import { lagosTime } from "../values";
import type { Bank } from "./bank";

export const bankB: Bank = {
  name: "Bank B",
  domain: "bank-b.example",
  labels: [
    { field: "account", label: /^a\/c no$/i },
    { field: "amount", label: /^deposit received$/i, implies: "CREDIT" },
    { field: "amount", label: /^withdrawal posted$/i, implies: "DEBIT" },
    { field: "date", label: /^value date$/i },
    { field: "description", label: /^description$/i },
    { field: "reference", label: /^txn id$/i },
    { field: "balance", label: /^bal$/i },
    { field: "status", label: /^status$/i },
  ],
  // 31/12/2026 05:00 PM WAT, day first
  parseDate(text) {
    const m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}) ([AP])M(?: WAT)?$/i);
    if (!m || +m[4] < 1 || +m[4] > 12) return null;
    return lagosTime(+m[3], +m[2], +m[1], (+m[4] % 12) + (m[6].toUpperCase() === "P" ? 12 : 0), +m[5]);
  },
  subjectType: (subject) => (/\|\s*CR\s*\|/i.test(subject) ? "CREDIT" : /\|\s*DR\s*\|/i.test(subject) ? "DEBIT" : null),
};
