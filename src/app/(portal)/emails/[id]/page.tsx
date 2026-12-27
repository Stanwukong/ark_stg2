import Link from "next/link";
import { notFound } from "next/navigation";
import { closeReview } from "@/app/(portal)/imports/actions";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Disclosure, linkClass, PageTitle, TextArea } from "@/components/ui";
import { requireRole, staff } from "@/lib/auth";
import { label, moment } from "@/lib/format";
import { readable } from "@/lib/ingest/text";
import { getEmail, isId, outcomeLabel } from "@/lib/records";

const fieldNames = ["account", "type", "amount", "date", "reference", "description", "balance", "status"];
const Lines = ({ children }: { children: string }) => (
  <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-slate-50 p-3 font-mono text-xs">{children}</pre>
);

export default async function EmailPage({ params }: PageProps<"/emails/[id]">) {
  const profile = await requireRole();
  const { id } = await params;
  const found = isId(id) ? await getEmail(id) : null;
  if (!found) notFound();
  const { email, results, held } = found;
  const [latest] = results;
  // Importing an email again makes its latest result "duplicate", but it is still the source of its transaction.
  const isSource = results.some((result) => result.outcome === "posted" || result.outcome === "duplicate");
  const transaction = results.find((result) => result.transaction_id)?.transaction_id;
  const details = [["From", email.sender], ["To", email.recipient], ["Sent", moment(email.sent_at)], ["Message ID", email.message_id]];
  return (
    <>
      <PageTitle title={email.subject ?? "No subject"}
        detail={latest && (
          <span className="flex flex-wrap items-center gap-2">
            {isSource ? <><Badge value="posted" text="Source of a posted transaction" />{transaction && <Link href={`/transactions/${transaction}`} className={linkClass}>Open the transaction</Link>}</> : <><Badge value={latest.outcome} text={outcomeLabel[latest.outcome]} />{latest.reason}</>}
          </span>
        )} />
      <div className="grid items-start gap-x-6 lg:grid-cols-2">
        <Card title="Original email">
          <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {details.map(([name, value]) => (
              <div key={name} className="contents"><dt className="text-slate-600">{name}</dt><dd className="break-all">{value ?? "Not given"}</dd></div>
            ))}
          </dl>
          <Lines>{readable(email)}</Lines>
          <Disclosure summary="Show exactly as received"><Lines>{email.source}</Lines></Disclosure>
        </Card>
        <div>
          <Card title="What was read from it">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {fieldNames.map((name) => (
                <div key={name} className="contents">
                  <dt className="text-slate-600">{label(name)}</dt>
                  <dd className={`break-words ${latest?.fields[name] ? "" : "text-slate-500"}`}>{latest?.fields[name] || "Not found"}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {held && staff.includes(profile.role) && (
            <Card title={held.reviewed_at ? "Closed" : "Close this email"}>
              {held.reviewed_at
                ? <p className="text-sm">{held.note}<span className="block text-slate-600">{moment(held.reviewed_at)}</span></p>
                : (
                  <ActionForm action={closeReview} submit="Close with note">
                    <p className="text-sm text-slate-600">Record what you found. The email stays unposted.</p>
                    <input type="hidden" name="email_id" value={email.id} />
                    <TextArea label="Note" name="note" required />
                  </ActionForm>
                )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
