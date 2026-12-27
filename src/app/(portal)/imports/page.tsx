import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Field, linkClass, Num, PageTitle, Table } from "@/components/ui";
import { requireRole, staff } from "@/lib/auth";
import { moment, number } from "@/lib/format";
import { listBatches, type Outcome } from "@/lib/records";
import { importFile } from "./actions";

const notHeld: Outcome[] = ["posted", "duplicate", "failed", "non_transaction"];

export default async function ImportsPage() {
  await requireRole(...staff);
  const batches = await listBatches();
  return (
    <>
      <PageTitle title="Imports" detail="Add bank alert emails. Importing the same emails again never adds a transaction twice." />
      <Card title="Import emails">
        <ActionForm action={importFile} submit="Import">
          <Field label="File" name="file" type="file" accept=".mbox,.csv" required hint="A .mbox or .csv email export, up to 3.5 MB" />
        </ActionForm>
      </Card>
      <Card title="Recent imports">
        <Table columns={["File", "Imported", "#Emails", "#Posted", "#Duplicates", "#Held for review"]} empty="Nothing has been imported yet.">
          {batches.map((batch) => {
            const sum = (keep: (outcome: Outcome) => boolean) =>
              number(batch.counts.filter((c) => keep(c.outcome)).reduce((total, c) => total + c.emails, 0));
            return (
              <tr key={batch.id}>
                <td><Link href={`/imports/${batch.id}`} className={linkClass}>{batch.file_name}</Link></td>
                <td className="whitespace-nowrap">{moment(batch.created_at)}</td>
                <Num>{sum(() => true)}</Num>
                <Num>{sum((o) => o === "posted")}</Num>
                <Num>{sum((o) => o === "duplicate")}</Num>
                <Num>{sum((o) => !notHeld.includes(o))}</Num>
              </tr>
            );
          })}
        </Table>
      </Card>
    </>
  );
}
