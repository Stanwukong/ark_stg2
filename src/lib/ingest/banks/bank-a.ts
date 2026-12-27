import { lagosTime } from "../values";
import type { Bank } from "./bank";

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export const bankA: Bank = {
  name: "Bank A",
  domain: "bank-a.example",
  labels: [
    { field: "account", label: /^account$/i },
    { field: "type", label: /^transaction type$/i },
    { field: "amount", label: /^amount$/i },
    { field: "date", label: /^transaction date$/i },
    { field: "description", label: /^narration$/i },
    { field: "reference", label: /^reference$/i },
    { field: "balance", label: /^available balance$/i },
    { field: "status", label: /^status$/i },
  ],
  // 31-Dec-2026 17:00 WAT
  parseDate(text) {
    const m = text.match(/^(\d{1,2})-([a-z]{3})-(\d{4}) (\d{1,2}):(\d{2})(?: WAT)?$/i);
    return m && lagosTime(+m[3], months.indexOf(m[2].toLowerCase()) + 1, +m[1], +m[4], +m[5]);
  },
  subjectType: (subject) => (/\bcredit alert\b/i.test(subject) ? "CREDIT" : /\bdebit alert\b/i.test(subject) ? "DEBIT" : null),
};
