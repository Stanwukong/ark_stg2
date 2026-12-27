import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Disclosure, Field, linkClass, Num, PageTitle, Table } from "@/components/ui";
import { requireRole, staff } from "@/lib/auth";
import { demoPassword, samples } from "@/lib/demo";
import { moment, number } from "@/lib/format";
import { listBatches, type Outcome } from "@/lib/records";
import { importFile, resetDemo } from "./actions";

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
      {demoPassword() && (
        <Card title="Sample files">
          <p className="text-sm">Download a file, then import it above. All companies and emails are fictional.</p>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
            {samples.map(({ file, detail }) => (
              <li key={file}><a href={`/samples/${file}`} download className={linkClass}>{file}</a><span className="block text-slate-600">{detail}</span></li>
            ))}
          </ol>
          <Disclosure summary="Reset demo data">
            <ActionForm action={resetDemo} submit="Reset demo data">
              <p className="text-sm">This removes every import, transaction, alert, note and AI report for everyone using the demo, and restores the original alert limits.</p>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required /> I want to clear the demo data</label>
            </ActionForm>
          </Disclosure>
        </Card>
      )}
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
