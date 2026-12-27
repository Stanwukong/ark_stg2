import { z } from "zod";
import { categories } from "./ingest/describe";

const amount = z.string().trim().transform((text) => text.replaceAll(",", "")).pipe(z.string().regex(/^\d{1,16}(\.\d{1,2})?$/)).optional().catch(undefined);

/** Register filters from the address bar. A value that makes no sense is dropped, and its field shows empty. */
const schema = z.object({
  q: z.string().trim().max(100).catch(""),
  company: z.uuid().optional().catch(undefined),
  account: z.uuid().optional().catch(undefined),
  type: z.enum(["credit", "debit"]).optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  category: z.enum(categories).optional().catch(undefined),
  min: amount,
  max: amount,
  sort: z.enum(["largest"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(100_000).catch(1),
});
export type Filters = z.output<typeof schema>;
export const parseFilters = (params: Record<string, string | string[] | undefined>): Filters => schema.parse(params);

/** The filters as a query string, without empty values. */
export function filterQuery(filters: Partial<Filters>): string {
  const pairs = Object.entries(filters).filter(([name, value]) => value && !(name === "page" && value === 1));
  return new URLSearchParams(pairs.map(([name, value]) => [name, String(value)])).toString();
}

/** Matches the text as typed, so "%" and "_" are ordinary characters. PostgREST turns "*" into "%", so it becomes "any one character". */
export const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&").replaceAll("*", "_")}%`;

/** A cell for a spreadsheet. Email text that starts like a formula is quoted, so opening the file cannot run it. */
export function csvCell(value: string | number | null): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export const csvLine = (cells: (string | number | null)[]) => `${cells.map(csvCell).join(",")}\r\n`;
