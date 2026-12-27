import Link from "next/link";
import { accountName, AlertTable, CashFlowCard, PostingTable, TotalStats } from "@/components/records";
import { Badge, Card, linkClass, Num, PageTitle, Table } from "@/components/ui";
import { requireRole, staff } from "@/lib/auth";
import { moment, naira, number } from "@/lib/format";
import { getDashboard } from "@/lib/records";

export default async function OverviewPage() {
  const profile = await requireRole();
  const { accounts, totals, days, recent, alerts } = await getDashboard();
  if (!totals) return <><PageTitle title="Overview" /><Card><p className="text-sm">No company has been assigned to you yet. Ask an administrator for access.</p></Card></>;
  const companies = [...new Map(accounts.map((row) => [row.company_id, { id: row.company_id, name: row.company }])).values()];
  return (
    <>
      <PageTitle title="Overview" detail={companies.map((company) => company.name).join(" and ")} />
      {totals.transactions === 0 && (
        <Card><p className="text-sm">No transactions yet, so every balance is the opening balance.{" "}
          {staff.includes(profile.role) && <Link href="/imports" className={linkClass}>Import bank emails</Link>}</p></Card>
      )}
      <Card title={`Open alerts (${number(alerts.count)})`} action={<Link href="/alerts" className={linkClass}>See all alerts</Link>}>
        <AlertTable alerts={alerts.rows} companies={companies} empty="No open alerts." />
      </Card>
      <TotalStats totals={totals} balanceNote="Opening balances plus net cash flow. Not a bank figure." />
      <Card title="Companies">
        <Table columns={["Company", "#Estimated balance", "#Bank-reported balance", "#Inflow", "#Outflow", "#Net", "#Transactions", "#Open alerts"]} empty="No companies.">
          {accounts.map((row) => (
            <tr key={row.account_id}>
              <td><Link href={`/companies/${row.company_id}`} className={linkClass}>{row.company}</Link><span className="block whitespace-nowrap text-slate-600">{accountName(row)}</span>
                <Link href={`/companies/${row.company_id}/insights`} className={linkClass}>AI insights</Link></td>
              <Num>{naira(row.estimated_balance)}{row.below_floor && <span className="mt-0.5 block"><Badge value="below_floor" /></span>}</Num>
              <Num>{row.reported_balance ? <>{naira(row.reported_balance)}<span className="block text-xs text-slate-600">{moment(row.reported_at)}</span></> : "None yet"}</Num>
              <Num>{naira(row.inflow)}</Num>
              <Num>{naira(row.outflow)}</Num>
              <Num>{naira(row.net)}</Num>
              <Num>{number(row.transactions)}</Num>
              <Num><Link href={`/alerts?company=${row.company_id}`} className={linkClass}>{number(row.company_open_alerts)}</Link></Num>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-sm text-slate-600">The bank-reported balance is from the latest email that gave one, so it can be older than the estimate.</p>
      </Card>
      <CashFlowCard days={days} />
      <Card title="Recent transactions" action={<Link href="/transactions" className={linkClass}>See all transactions</Link>}>
        <PostingTable postings={recent} company empty="No transactions yet." />
      </Card>
    </>
  );
}
