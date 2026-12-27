import Link from "next/link";
import { Badge, Card, linkClass, PageTitle, Table } from "@/components/ui";
import { requireRole, staff } from "@/lib/auth";
import { moment } from "@/lib/format";
import { listHeld, outcomeLabel, type Held } from "@/lib/records";

const Rows = (rows: Held[]) => rows.map((row) => (
  <tr key={row.email_id}>
    <td><Link href={`/emails/${row.email_id}`} className={linkClass}>{row.reference ?? row.subject ?? "No subject"}</Link>
      <span className="block text-slate-600">{row.reviewed_at ? row.note : row.reason}</span></td>
    <td><Badge value={row.outcome} text={outcomeLabel[row.outcome]} /></td>
    <td className="whitespace-nowrap">{moment(row.reviewed_at ?? row.sent_at)}</td>
  </tr>
));

export default async function ReviewPage() {
  await requireRole(...staff);
  const held = await listHeld();
  return (
    <>
      <PageTitle title="Review" detail="These emails changed no balance, because something in them was missing, unclear or in conflict." />
      <Card title="Waiting for review">
        <Table columns={["Email and reason", "Problem", "Sent"]} empty="Nothing is waiting for review.">{Rows(held.filter((row) => !row.reviewed_at))}</Table>
      </Card>
      <Card title="Closed">
        <Table columns={["Email and note", "Problem", "Closed"]} empty="No emails have been closed yet.">{Rows(held.filter((row) => row.reviewed_at))}</Table>
      </Card>
    </>
  );
}
