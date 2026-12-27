import { z } from "zod";
import type { Fact } from "./facts";

const point = z.object({ text: z.string(), facts: z.array(z.string()) });
/** The shape the model must return. Each point names the facts it relies on. */
export const reportSchema = z.object({
  summary: z.array(point), unusual_activity: z.array(point), risks: z.array(point), cash_flow: z.array(point), recommendations: z.array(point),
});
export type Report = z.output<typeof reportSchema>;
export const sections = ["summary", "unusual_activity", "risks", "cash_flow", "recommendations"] as const;

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const month = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b";
const words = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
  "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const scale = "(?:\\s*(?:thousand|million|billion|trillion|bn|[mk])\\b)?";
const plain = (digits: string) => digits.replaceAll(",", "").replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

/** Every date, time, amount, percentage, number and reference in a text, each in one standard form. */
export function claims(text: string): Set<string> {
  const found = new Set<string>();
  let rest = text;
  const take = (pattern: string, use: (match: string[]) => void) => {
    rest = rest.replace(new RegExp(pattern, "gi"), (...match) => {
      use(match as string[]);
      return " ; ";
    });
  };
  const onDay = (name: string, days: string, year?: string) => {
    for (const n of days.match(/\d+/g) ?? []) found.add(`date ${Number(n)} ${name.slice(0, 3).toLowerCase()}`);
    if (year) found.add(`year ${year}`);
  };
  take("\\b(\\d{4})-(\\d{2})-(\\d{2})\\b", ([, y, m, d]) => onDay(months[Number(m) - 1] ?? "?", d, y));
  // "24 December 2026", "24 to 26 Dec" and "24, 25 and 26 December"
  take(`(?<![\\d.,₦])((?:\\d{1,2}(?:st|nd|rd|th)?\\s*(?:,|and|to|&|-|–|—)\\s*)*\\d{1,2})(?:st|nd|rd|th)?\\s+${month}\\.?(?:,?\\s+(\\d{4}))?`, ([, d, m, y]) => onDay(m, d, y));
  take(`\\b${month}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d)(?:,?\\s+(\\d{4}))?`, ([, m, d, y]) => onDay(m, d, y));
  take(`\\b${month}\\.?\\s+(\\d{4})\\b`, ([, , y]) => found.add(`year ${y}`));
  take("\\b(\\d{1,2}):(\\d{2})\\b", ([, h, m]) => found.add(`time ${Number(h)}:${m}`));
  // A rounded amount such as "₦80.3 million" keeps its scale, so it never equals an exact fact.
  take(`(?:₦|\\bNGN|\\bN(?=\\d))\\s*[-−]?\\s*(\\d[\\d,]*(?:\\.\\d+)?)(${scale})`, ([, n, s]) => found.add(`money ${plain(n)}${s.toLowerCase()}`));
  take("(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:%|per ?cent\\b|percent\\b)", ([, n]) => found.add(`percent ${plain(n)}`));
  rest = rest.replace(/(\d)-(?=[a-z])/gi, "$1 "); // "3-day" is a number and a word
  take("(?<![\\w/-])(?=[\\w/-]*\\d)(?=[\\w/-]*[a-z])[a-z0-9][\\w/-]*", ([whole]) => found.add(`reference ${whole.toUpperCase()}`));
  take(`(\\d[\\d,]*(?:\\.\\d+)?)(${scale})`, ([, n, s]) => found.add(`number ${plain(n)}${s.toLowerCase()}`));
  take(`\\b(${words.join("|")})\\b`, ([, word]) => found.add(`number ${words.indexOf(word.toLowerCase()) + 2}`));
  return found;
}

/** Problems that stop a report from being shown. An empty list means that it passed. */
export function checkReport(report: Report, facts: Fact[]): string[] {
  const known = new Map(facts.map((fact) => [fact.id, fact]));
  const problems: string[] = [];
  for (const section of sections) {
    const points = report[section];
    if (points.length > 6) problems.push(`${section} has more than 6 points.`);
    if (section === "summary" && points.length === 0) problems.push("summary is empty.");
    for (const { text, facts: cited } of points) {
      const where = `${section}: "${text.slice(0, 80)}"`;
      if (!text.trim() || text.length > 600) problems.push(`${where} is empty or longer than 600 characters.`);
      if (cited.length === 0) problems.push(`${where} names no fact.`);
      for (const id of cited) if (!known.has(id)) problems.push(`${where} names the fact "${id}", which does not exist.`);
      const allowed = new Set(cited.flatMap((id) => [...claims(known.get(id)?.text ?? "")]));
      for (const claim of claims(text)) if (!allowed.has(claim)) problems.push(`${where} contains "${claim}", which is not in the facts it names.`);
    }
  }
  return problems;
}
