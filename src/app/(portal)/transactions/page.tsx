import Link from "next/link";
import { accountName, PostingTable } from "@/components/records";
import { Card, Field, linkClass, options, PageTitle, primaryButton, secondaryButton, Select } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { number } from "@/lib/format";
import { listAccounts, listPostings } from "@/lib/records";
import { filterQuery, parseFilters } from "@/lib/register";

export default async function RegisterPage({ searchParams }: PageProps<"/transactions">) {
  await requireRole();
  const filters = parseFilters(await searchParams);
  const [accounts, { rows, count, page, pages }] = await Promise.all([listAccounts(), listPostings(filters, 50)]);
  const companies = [...new Map(accounts.map((row) => [row.company_id, { value: row.company_id, label: row.company }])).values()];
  const query = filterQuery({ ...filters, page: 1 });
  const pageLink = (to: number) => `/transactions?${filterQuery({ ...filters, page: to })}`;
  return (
    <>
      <PageTitle title="Transactions" detail="Every posted transaction, newest first. The estimated balance is ours, not the bank's."
        action={count > 0 && <a href={`/transactions/export?${query}`} download className={secondaryButton}>Export {number(count)} as CSV</a>} />
      <Card>
        <form key={query} className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" name="q" type="search" defaultValue={filters.q} maxLength={100} placeholder="Reference, description or category" />
          <Select label="Company" name="company" choices={companies} placeholder="All companies" defaultValue={filters.company ?? ""} />
          <Select label="Account" name="account" placeholder="All accounts" defaultValue={filters.account ?? ""}
            choices={accounts.map((row) => ({ value: row.account_id, label: `${accountName(row)}, ${row.company}` }))} />
          <Select label="Type" name="type" choices={options(["credit", "debit"])} placeholder="Credits and debits" defaultValue={filters.type ?? ""} />
          <Field label="From" name="from" type="date" defaultValue={filters.from} />
          <Field label="To" name="to" type="date" defaultValue={filters.to} />
          <div className="flex items-center gap-4">
            <button className={primaryButton}>Apply</button>
            {query && <Link href="/transactions" className={linkClass}>Clear</Link>}
          </div>
        </form>
      </Card>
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
