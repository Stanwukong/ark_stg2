import type { NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { sortableTime } from "@/lib/format";
import { listPostings, type Posting } from "@/lib/records";
import { csvLine, parseFilters } from "@/lib/register";

const columns: [string, (row: Posting) => string | number | null][] = [
  ["Date (Nigeria)", (row) => sortableTime(row.occurred_at)], ["Company", (row) => row.company], ["Bank", (row) => row.bank],
  ["Account ending", (row) => row.suffix], ["Reference", (row) => row.reference], ["Type", (row) => row.type], ["Amount (NGN)", (row) => row.amount],
  ["Description", (row) => row.description], ["Counterparty", (row) => row.counterparty], ["Category", (row) => row.category],
  ["Estimated balance (NGN)", (row) => row.estimated_balance], ["Bank-reported balance (NGN)", (row) => row.reported_balance],
  ["Source emails", (row) => row.emails],
];

/** The register with the same filters. It reads as the signed-in user, so RLS limits it like the page. */
export async function GET(request: NextRequest) {
  await requireRole();
  const filters = parseFilters(Object.fromEntries(request.nextUrl.searchParams));
  let csv = `\ufeff${csvLine(columns.map(([name]) => name))}`; // the mark tells Excel that the file is UTF-8
  for (let page = 1, pages = 1; page <= pages; page++) {
    const result = await listPostings({ ...filters, page }, 500);
    pages = result.pages;
    for (const row of result.rows) csv += csvLine(columns.map(([, value]) => value(row)));
  }
  return new Response(csv, { headers: {
    "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="transactions.csv"', "cache-control": "private, no-store",
  } });
}
