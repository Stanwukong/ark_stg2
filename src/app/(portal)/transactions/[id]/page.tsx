import Link from "next/link";
import { notFound } from "next/navigation";
import { accountName, AlertTable } from "@/components/records";
import { Badge, Card, Details, linkClass, PageTitle, Table } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { label, moment, naira } from "@/lib/format";
import { getPosting, isId } from "@/lib/records";

export default async function TransactionPage({ params }: PageProps<"/transactions/[id]">) {
  await requireRole();
  const { id } = await params;
  const found = isId(id) ? await getPosting(id) : null;
  if (!found) notFound();
  const { posting, emails, conflicts, alerts } = found;
  const differs = posting.balance_difference !== null && Number(posting.balance_difference) !== 0;
  return (
    <>
      <PageTitle title={`${label(posting.type)} of ${naira(posting.amount)}`} detail={`${posting.reference}, ${moment(posting.occurred_at)}`} />
      <div className="grid items-start gap-x-6 lg:grid-cols-2">
        <Card title="Details">
          <Details items={[
            ["Company", <Link key="company" href={`/companies/${posting.company_id}`} className={linkClass}>{posting.company}</Link>],
            ["Account", accountName(posting)], ["Reference", posting.reference], ["Type", label(posting.type)], ["Amount", naira(posting.amount)],
            ["Date", moment(posting.occurred_at)], ["Description", posting.description ?? "Not given"],
            ["Counterparty", posting.counterparty ?? "Not named in the email"], ["Category", posting.category],
          ]} />
        </Card>
        <Card title="Balance after this transaction">
          <Details items={[
            ["Estimated", <span key="estimated">{naira(posting.estimated_balance)} {posting.below_floor && <Badge value="below_floor" />}</span>],
            ["Bank-reported", posting.reported_balance ? naira(posting.reported_balance) : "Not in the email"],
            ...(posting.balance_difference !== null ? [["Difference", differs ? naira(posting.balance_difference) : "None. The two agree."] as [string, string]] : []),
          ]} />
          <p className="mt-3 text-sm text-slate-600">
            {differs ? "The bank's figure does not match ours. A transaction email may be missing." : "The estimate is the opening balance plus every credit and minus every debit up to this one."}
          </p>
        </Card>
      </div>
      <Card title={`Source emails (${emails.length})`}>
        <Table columns={["Email", "From", "Sent"]} empty="No source email found.">
          {emails.map((email) => (
            <tr key={email.id}>
              <td><Link href={`/emails/${email.id}`} className={linkClass}>{email.subject ?? "No subject"}</Link><span className="block break-all text-xs text-slate-600">{email.message_id}</span></td>
              <td className="break-all">{email.sender ?? "Not given"}</td>
              <td className="whitespace-nowrap">{moment(email.sent_at)}</td>
            </tr>
          ))}
        </Table>
      </Card>
      {conflicts.length > 0 && (
        <Card title="Emails that disagree with it">
          <Table columns={["Email", "Reason"]} empty="">
            {conflicts.map((row) => (
              <tr key={row.email_id}><td className="whitespace-nowrap"><Link href={`/emails/${row.email_id}`} className={linkClass}>Open the email</Link></td><td>{row.reason}</td></tr>
            ))}
          </Table>
        </Card>
      )}
      <Card title="Alerts that include it"><AlertTable alerts={alerts} empty="No current alert includes this transaction." /></Card>
    </>
  );
}
