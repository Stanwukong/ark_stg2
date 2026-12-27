import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, linkClass, Num, PageTitle, Stats, Table } from "@/components/ui";
import { requireRole, staff } from "@/lib/auth";
import { moment, number } from "@/lib/format";
import { isId, listBatches, listNotPosted, outcomeLabel, outcomes, type Outcome } from "@/lib/records";

const meaning: Record<Outcome, string> = {
  posted: "New transactions", duplicate: "Already posted, linked as another source",
  conflicting_reference: "Same reference, different details", missing_or_invalid_amount: "No usable naira amount",
  invalid_date: "The date is missing or does not exist", unknown_sender_or_account: "Not from a known bank or account",
  needs_review: "Something else is unclear", failed: "Attempts that did not go through", non_transaction: "Notices with no transaction",
};

export default async function ImportPage({ params }: PageProps<"/imports/[id]">) {
  await requireRole(...staff);
  const { id } = await params;
  const [batch] = isId(id) ? await listBatches(id) : [];
  if (!batch) notFound();
  const others = await listNotPosted(id);
  const count = (outcome: Outcome) => batch.counts.find((row) => row.outcome === outcome)?.emails ?? 0;
  const total = batch.counts.reduce((sum, row) => sum + row.emails, 0);
  return (
    <>
      <PageTitle title={batch.file_name} detail={`Imported ${moment(batch.created_at)}. ${number(total)} emails read.`}
        action={<span className="flex flex-wrap gap-4"><Link href="/alerts" className={linkClass}>See alerts</Link><Link href="/review" className={linkClass}>Open the review queue</Link></span>} />
      <Stats items={outcomes.filter((outcome) => outcome === "posted" || count(outcome) > 0)
        .map((outcome) => ({ label: outcomeLabel[outcome], value: number(count(outcome)), detail: meaning[outcome] }))} />
      <Card title="Emails that did not add a transaction">
        <Table columns={["#Position", "Email", "Result", "Reason"]} empty="Every email added a transaction.">
          {others.map((row) => (
            <tr key={row.id}>
              <Num>{row.position}</Num>
              <td><Link href={`/emails/${row.email_id}`} className={linkClass}>{row.reference ?? row.email.subject ?? "No subject"}</Link></td>
              <td><Badge value={row.outcome} text={outcomeLabel[row.outcome]} /></td>
              <td>{row.reason ?? "This transaction was already posted."}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
