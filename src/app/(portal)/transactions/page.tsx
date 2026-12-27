import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { accountName, PostingTable } from "@/components/records";
import { Card, Field, linkClass, options, PageTitle, primaryButton, secondaryButton, Select, Stats } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { naira, number } from "@/lib/format";
import { categories } from "@/lib/ingest/describe";
import { listAccounts, listPostings } from "@/lib/records";
import { filterQuery, parseFilters } from "@/lib/register";
import { askQuestion } from "./actions";

export const maxDuration = 60; // a question waits for the AI service

export default async function RegisterPage({ searchParams }: PageProps<"/transactions">) {
  await requireRole();
  const params = await searchParams;
  const filters = parseFilters(params);
  const asked = typeof params.asked === "string" ? params.asked.slice(0, 300) : "";
  const [accounts, { rows, totals, count, page, pages }] = await Promise.all([listAccounts(), listPostings(filters, 50)]);
  const companies = [...new Map(accounts.map((row) => [row.company_id, { value: row.company_id, label: row.company }])).values()];
  const query = filterQuery({ ...filters, page: 1 });
  const pageLink = (to: number) => `/transactions?${filterQuery({ ...filters, page: to })}`;
  return (
    <>
      <PageTitle title="Transactions" detail="Every posted transaction. The estimated balance is ours, not the bank's."
        action={count > 0 && <a href={`/transactions/export?${query}`} download className={secondaryButton}>Export {number(count)} as CSV</a>} />
      <Card title="Ask a question">
        <ActionForm action={askQuestion} submit="Find transactions" keepValues>
          <Field label="Question" name="question" required maxLength={300} defaultValue={asked} placeholder="How much did Alpha spend on fuel after 27 December?"
            hint="AI turns the question into the filters below. It does not see any transactions, and the database does the search and the totals." />
        </ActionForm>
        {asked && <p className="mt-3 text-sm">These filters came from your question. Check that they match what you meant, and change them if not.</p>}
      </Card>
      <Card title="Filters">
        <form key={query} className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" name="q" type="search" defaultValue={filters.q} maxLength={100} placeholder="Reference, description or category" />
          <Select label="Company" name="company" choices={companies} placeholder="All companies" defaultValue={filters.company ?? ""} />
          <Select label="Account" name="account" placeholder="All accounts" defaultValue={filters.account ?? ""}
            choices={accounts.map((row) => ({ value: row.account_id, label: `${accountName(row)}, ${row.company}` }))} />
          <Select label="Type" name="type" choices={options(["credit", "debit"])} placeholder="Credits and debits" defaultValue={filters.type ?? ""} />
          <Select label="Category" name="category" choices={categories.map((name) => ({ value: name, label: name }))} placeholder="All categories" defaultValue={filters.category ?? ""} />
          <Field label="Smallest amount (₦)" name="min" inputMode="decimal" defaultValue={filters.min} />
          <Field label="Largest amount (₦)" name="max" inputMode="decimal" defaultValue={filters.max} />
          <Select label="Order" name="sort" choices={[{ value: "largest", label: "Largest first" }]} placeholder="Newest first" defaultValue={filters.sort ?? ""} />
          <Field label="From" name="from" type="date" defaultValue={filters.from} />
          <Field label="To" name="to" type="date" defaultValue={filters.to} />
          <div className="flex items-center gap-4">
            <button className={primaryButton}>Apply</button>
            {query && <Link href="/transactions" className={linkClass}>Clear</Link>}
          </div>
        </form>
      </Card>
      <Stats items={[
        { label: "Matching transactions", value: number(count) }, { label: "Total inflow", value: naira(totals.inflow) }, { label: "Total outflow", value: naira(totals.outflow) },
      ]} />
      <Card title={`${number(count)} ${count === 1 ? "transaction" : "transactions"}`}>
        <PostingTable postings={rows} company empty={query ? "Nothing matches these filters." : "No transactions yet."} />
        {pages > 1 && (
          <nav aria-label="Pages" className="mt-4 flex items-center gap-4 text-sm">
            {page > 1 && <Link href={pageLink(page - 1)} className={linkClass}>Newer</Link>}
            <span>Page {number(page)} of {number(pages)}</span>
            {page < pages && <Link href={pageLink(page + 1)} className={linkClass}>Older</Link>}
          </nav>
        )}
      </Card>
    </>
  );
}
