import Link from "next/link";
import { notFound } from "next/navigation";
import { BalanceChart } from "@/components/charts";
import { accountName, AlertTable, CashFlowCard, PostingTable, TotalStats } from "@/components/records";
import { Badge, Card, linkClass, Num, PageTitle, secondaryButton, Stats, Table } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { day, moment, naira, number } from "@/lib/format";
import { balanceHistory, getDashboard, isId, listMismatches } from "@/lib/records";

export default async function CompanyPage({ params }: PageProps<"/companies/[id]">) {
  await requireRole();
  const { id } = await params;
  const { accounts, totals, days, recent, alerts } = isId(id) ? await getDashboard(id) : { accounts: [], totals: null, days: [], recent: [], alerts: { rows: [], count: 0 } };
  if (!totals || accounts.length === 0) notFound();
  const histories = await Promise.all(accounts.map((account) => balanceHistory(account.account_id)));
  const mismatches = totals.balance_mismatches > 0 ? await listMismatches(id) : [];
  return (
    <>
      <PageTitle title={accounts[0].company} detail={accounts.map(accountName).join(", ")}
        action={<Link href={`/companies/${id}/insights`} className={secondaryButton}>AI insights</Link>} />
      <Card title={`Open alerts (${number(alerts.count)})`} action={<Link href={`/alerts?company=${id}`} className={linkClass}>See all alerts</Link>}>
        <AlertTable alerts={alerts.rows} empty="No open alerts." />
        {totals.postings_below_floor > 0 && (
          <p className="mt-3 text-sm text-slate-600">The balance was below the floor after {number(totals.postings_below_floor)} transactions. Each unbroken period below it is one alert.</p>
        )}
      </Card>
      <TotalStats totals={totals} balanceNote="Calculated from transactions. Not a bank figure." />
      {accounts.map((account, i) => (
        <Card key={account.account_id} title={`Balance: ${accountName(account)}`} action={account.below_floor && <Badge value="below_floor" text="Below the floor now" />}>
          <Stats items={[
            { label: "Estimated balance", value: naira(account.estimated_balance), detail: account.last_transaction_at ? `After ${moment(account.last_transaction_at)}` : "No transactions yet" },
            { label: "Bank-reported balance", value: account.reported_balance ? naira(account.reported_balance) : "None yet", detail: account.reported_balance ? `From the bank's email of ${moment(account.reported_at)}` : "No email has included one" },
            { label: "Lowest estimated balance", value: account.lowest_balance ? naira(account.lowest_balance) : "None yet", detail: `Floor ${naira(account.liquidity_floor)}` },
            { label: "Opening balance", value: naira(account.opening_balance), detail: `Start of ${day(account.opening_on)}` },
          ]} />
          {histories[i].length > 0 && (
            <>
              <BalanceChart points={histories[i]} floor={account.liquidity_floor} />
              <p className="mt-2 text-sm text-slate-600">
                Estimated balance after each transaction.{" "}
                <Link href={`/transactions?account=${account.account_id}`} className={linkClass}>See the figures as a list</Link>
              </p>
            </>
          )}
        </Card>
      ))}
      <Card title="Estimated against bank-reported">
        <p className="text-sm">
          {totals.reported_balances === 0 ? "No bank email has included a balance yet, so the estimate cannot be compared."
            : totals.balance_mismatches === 0 ? `All ${number(totals.reported_balances)} balances reported by the bank agree with our estimate at the same moment.`
              : `${number(totals.balance_mismatches)} of ${number(totals.reported_balances)} balances reported by the bank ${totals.balance_mismatches === 1 ? "differs" : "differ"} from our estimate. A transaction email may be missing or late.`}
        </p>
        {mismatches.length > 0 && (
          <div className="mt-3">
            <Table columns={["Reference", "Date", "#Estimated", "#Bank-reported", "#Difference"]} empty="">
              {mismatches.map((row) => (
                <tr key={row.id}>
                  <td><Link href={`/transactions/${row.id}`} className={linkClass}>{row.reference}</Link></td>
                  <td className="whitespace-nowrap">{moment(row.occurred_at)}</td>
                  <Num>{naira(row.estimated_balance)}</Num><Num>{naira(row.reported_balance ?? "0")}</Num><Num>{naira(row.balance_difference)}</Num>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </Card>
      <CashFlowCard days={days} />
      <Card title="Recent transactions" action={<Link href={`/transactions?company=${id}`} className={linkClass}>See all transactions</Link>}>
        <PostingTable postings={recent} empty="No transactions yet." />
      </Card>
    </>
  );
}
