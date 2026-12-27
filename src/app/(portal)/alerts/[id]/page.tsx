import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PostingTable } from "@/components/records";
import { Badge, Card, Details, Disclosure, linkClass, PageTitle, TextArea } from "@/components/ui";
import { alertTitle, ruleLabel, ruleText } from "@/lib/alerts";
import { requireRole, staff } from "@/lib/auth";
import { moment, naira, number } from "@/lib/format";
import { getAlert, isId, type Alert } from "@/lib/records";
import { addNote, setStatus } from "../actions";

function figures(alert: Alert): [string, string][] {
  const { rule, measured_value: value, threshold_value: limit } = alert;
  const money = (amount: string | null) => (amount === null ? "Not given" : naira(amount));
  const plain = (amount: string | null) => number(Number(amount ?? 0));
  switch (rule) {
    case "low_liquidity": return [["Lowest estimated balance", money(value)], ["Floor", money(limit)], ["Went below", moment(alert.starts_at)],
      ["Recovered", alert.ends_at ? moment(alert.ends_at) : "Not yet"]];
    case "large_outgoing": return [["Amount", money(value)], ["Limit", money(limit)], ["Date", moment(alert.starts_at)]];
    case "failed_debit": return [["Amount attempted", money(value)], ["Date", moment(alert.starts_at)]];
    case "net_outflow": return [["Days in a row", plain(value)], ["Alert from", `${plain(limit)} days`], ["First transaction", moment(alert.starts_at)],
      ["Ended", alert.ends_at ? moment(alert.ends_at) : "Not yet"]];
    case "counterparty_concentration": return [["Share of money paid out", `${plain(value)}%`], ["Limit", `${plain(limit)}%`],
      ["Counterparty", alert.counterparty ?? "Not known"], ["First payment", moment(alert.starts_at)]];
  }
}

function ChangeStatus({ alert, status, submit, note }: { alert: Alert; status: string; submit: string; note?: string }) {
  return (
    <ActionForm action={setStatus} submit={submit} compact={!note}>
      <input type="hidden" name="alert_id" value={alert.id} />
      <input type="hidden" name="status" value={status} />
      {note && <TextArea label={note} name="note" required />}
    </ActionForm>
  );
}

export default async function AlertPage({ params }: PageProps<"/alerts/[id]">) {
  const profile = await requireRole();
  const { id } = await params;
  const found = isId(id) ? await getAlert(id) : null;
  if (!found) notFound();
  const { alert, company, postings, notes, statusBy } = found;
  return (
    <>
      <PageTitle title={alertTitle(alert)} detail={
        <span className="flex flex-wrap items-center gap-2">
          <Badge value={alert.status} />{ruleLabel[alert.rule]}<Link href={`/companies/${company.id}`} className={linkClass}>{company.name}</Link>
        </span>
      } />
      <div className="grid items-start gap-x-6 lg:grid-cols-2">
        <Card title="Why this was raised">
          <p className="mb-3 text-sm">{ruleText(alert)}</p>
          <Details items={figures(alert)} />
          {alert.email_id && <p className="mt-3 text-sm"><Link href={`/emails/${alert.email_id}`} className={linkClass}>Open the bank&apos;s email</Link></p>}
        </Card>
        <Card title="Status">
          <p className="text-sm">
            {alert.status === "open" && "Open. Nobody is working on it yet."}
            {alert.status === "acknowledged" && `Acknowledged${statusBy ? ` by ${statusBy}` : ""}, ${moment(alert.status_at)}.`}
            {alert.status === "resolved" && `Resolved${statusBy ? ` by ${statusBy}` : ""}, ${moment(alert.status_at)}: ${alert.resolution_note}`}
            {alert.status === "cleared" && `Cleared ${moment(alert.status_at)}, because the current data or limits no longer call for it.`}
          </p>
          {staff.includes(profile.role) && alert.status !== "cleared" && (
            <div className="mt-3">
              {alert.status === "open" && <ChangeStatus alert={alert} status="acknowledged" submit="Acknowledge" />}
              {alert.status === "resolved" && <ChangeStatus alert={alert} status="open" submit="Reopen" />}
              {alert.status !== "resolved" && (
                <Disclosure summary="Resolve this alert"><ChangeStatus alert={alert} status="resolved" submit="Resolve" note="How was it resolved?" /></Disclosure>
              )}
            </div>
          )}
        </Card>
      </div>
      {alert.rule !== "failed_debit" && (
        <Card title={`Transactions (${number(alert.transactions)})`}>
          <PostingTable postings={postings} empty="No linked transactions." />
          {alert.transactions > postings.length && <p className="mt-3 text-sm text-slate-600">Showing the first {number(postings.length)}.</p>}
        </Card>
      )}
      <Card title="Notes">
        {notes.length === 0 && <p className="text-sm text-slate-600">No notes yet.</p>}
        <ul className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="text-sm"><p className="whitespace-pre-wrap break-words">{note.body}</p><p className="text-slate-600">{note.author ?? "Monitoring staff"}, {moment(note.created_at)}</p></li>
          ))}
        </ul>
        {staff.includes(profile.role) && (
          <Disclosure summary="Add a note">
            <ActionForm action={addNote} submit="Add note">
              <input type="hidden" name="alert_id" value={alert.id} />
              <TextArea label="Note" name="body" required />
            </ActionForm>
          </Disclosure>
        )}
      </Card>
    </>
  );
}
