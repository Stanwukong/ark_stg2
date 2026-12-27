import Link from "next/link";
import { CashFlowChart } from "@/components/charts";
import { Badge, Card, Disclosure, linkClass, Num, Stats, Table } from "@/components/ui";
import { alertTitle, ruleLabel } from "@/lib/alerts";
import { day, moment, naira, number } from "@/lib/format";
import type { Alert, Company, Day, Posting, Totals } from "@/lib/records";

/** Lists that several pages share. */

export const accountName = (account: { bank: string; suffix: string }) => `${account.bank} ••${account.suffix}`;

export function AlertTable({ alerts, companies, empty }: { alerts: Alert[]; companies?: Company[]; empty: string }) {
  return (
    <Table columns={["Alert", ...(companies ? ["~Company"] : []), "Started", "Status"]} empty={empty}>
      {alerts.map((alert) => {
        const company = companies?.find((row) => row.id === alert.company_id)?.name;
        return (
        <tr key={alert.id}>
          <td>
            <Link href={`/alerts/${alert.id}`} className={linkClass}>{alertTitle(alert)}</Link>
            <span className="block text-slate-600">{ruleLabel[alert.rule]}{alert.transactions > 1 && `, ${number(alert.transactions)} transactions`}</span>
            {company && <span className="block text-slate-600 sm:hidden">{company}</span>}
          </td>
          {companies && <td className="max-sm:hidden"><Link href={`/companies/${alert.company_id}`} className={linkClass}>{company}</Link></td>}
          <td className="sm:whitespace-nowrap">{moment(alert.starts_at)}</td>
          <td><Badge value={alert.status} /></td>
        </tr>
        );
      })}
    </Table>
  );
}

export function PostingTable({ postings, company, empty }: { postings: Posting[]; company?: boolean; empty: string }) {
  return (
    <Table columns={["Transaction", ...(company ? ["~Company"] : []), "Description", "#Amount", "#Estimated balance"]} empty={empty}>
      {postings.map((row) => (
        <tr key={row.id}>
          <td><Link href={`/transactions/${row.id}`} className={linkClass}>{row.reference}</Link><span className="block text-slate-600 sm:whitespace-nowrap">{moment(row.occurred_at)}</span></td>
          {company && <td className="max-sm:hidden">{row.company}<span className="block whitespace-nowrap text-slate-600">{accountName(row)}</span></td>}
          <td>
            {row.description ?? "Not given"}<span className="block text-slate-600">{row.category}</span>
            {company && <span className="block text-slate-600 sm:hidden">{row.company}</span>}
          </td>
          <Num><span className={row.type === "credit" ? "text-emerald-800" : ""}>{row.type === "credit" ? "+" : "−"}{naira(row.amount)}</span></Num>
          <Num>{naira(row.estimated_balance)}{row.below_floor && <span className="mt-0.5 block"><Badge value="below_floor" /></span>}</Num>
        </tr>
      ))}
    </Table>
  );
}

export const TotalStats = ({ totals, balanceNote }: { totals: Totals; balanceNote: string }) => (
  <Stats items={[
    { label: "Total inflow", value: naira(totals.inflow), detail: `${number(totals.credits)} credits` },
    { label: "Total outflow", value: naira(totals.outflow), detail: `${number(totals.debits)} debits` },
    { label: "Net cash flow", value: naira(totals.net), detail: `${number(totals.transactions)} transactions` },
    { label: "Estimated balance", value: naira(totals.estimated_balance), detail: balanceNote },
  ]} />
);

/** Adds the days that had no transactions, so that a gap in activity shows as a gap. */
function everyDay(days: Day[]): Day[] {
  const known = new Map(days.map((row) => [row.day, row]));
  const result: Day[] = [];
  const end = Date.parse(days[days.length - 1].day);
  for (let t = Math.max(Date.parse(days[0].day), end - 59 * 86_400_000); t <= end; t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    result.push(known.get(date) ?? { day: date, inflow: "0.00", outflow: "0.00", net: "0.00", transactions: 0 });
  }
  return result;
}

export function CashFlowCard({ days }: { days: Day[] }) {
  if (days.length === 0) return null;
  const all = everyDay(days);
  return (
    <Card title="Daily cash flow">
      <CashFlowChart days={all} />
      <Disclosure summary="Show as a table">
        <Table columns={["Day", "#Inflow", "#Outflow", "#Net", "#Transactions"]} empty="">
          {all.toReversed().map((row) => (
            <tr key={row.day}><td className="whitespace-nowrap">{day(row.day)}</td><Num>{naira(row.inflow)}</Num><Num>{naira(row.outflow)}</Num><Num>{naira(row.net)}</Num><Num>{number(row.transactions)}</Num></tr>
          ))}
        </Table>
      </Disclosure>
    </Card>
  );
}
