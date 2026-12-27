import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, linkClass, PageTitle } from "@/components/ui";
import { sections } from "@/lib/ai/check";
import { requireRole, staff } from "@/lib/auth";
import { label, moment } from "@/lib/format";
import { getFacts, isId, latestReport } from "@/lib/records";
import { createReport } from "./actions";

export const maxDuration = 120; // writing a report can take two requests to the AI service

export default async function InsightsPage({ params }: PageProps<"/companies/[id]/insights">) {
  const profile = await requireRole();
  const { id } = await params;
  const [current, saved] = isId(id) ? await Promise.all([getFacts(id), latestReport(id)]) : [null, null];
  if (!current) notFound();
  const outdated = saved !== null && saved.facts_hash !== current.hash;
  const empty = current.facts.totals.transactions === 0;
  const facts = new Map(saved?.facts.map((fact) => [fact.id, fact]));
  return (
    <>
      <PageTitle title="AI insights" detail={<Link href={`/companies/${id}`} className={linkClass}>{current.facts.company}</Link>} />
      <Card>
        {saved ? (
          <div className="space-y-2 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              {outdated ? <Badge value="open" text="Out of date" /> : <Badge value="posted" text="Up to date" />}
              {saved.model ? `Written by AI (${saved.model}), ${moment(saved.created_at)}.` : `Written by code and not by AI, ${moment(saved.created_at)}.`}
            </p>
            {outdated && <p>The company&apos;s transactions, alerts or limits have changed since this was written.</p>}
            <p className="text-slate-600">
              {saved.model
                ? "Code checked that every reference exists and that every figure matches the facts listed under it. The wording and advice are the AI's, so use your own judgement."
                : "The AI service was unavailable, or its report failed the checks. These points repeat the application's own figures."}
            </p>
          </div>
        ) : <p className="text-sm">{empty ? "There are no transactions to report on yet." : "No report has been written yet."}</p>}
        {staff.includes(profile.role) && !empty && (!saved?.model || outdated) && (
          <div className="mt-4">
            <ActionForm action={createReport} submit={saved ? "Write a new report" : "Write a report"}>
              <input type="hidden" name="company_id" value={id} />
              <p className="text-sm text-slate-600">This can take up to two minutes. The AI receives calculated figures, references, categories and company names. It does not receive emails or their descriptions.</p>
            </ActionForm>
          </div>
        )}
      </Card>
      {saved && sections.filter((section) => saved.report[section].length > 0).map((section) => (
        <Card key={section} title={label(section)}>
          <ul className="space-y-4">
            {saved.report[section].map((point, i) => (
              <li key={i} className="text-sm">
                <p>{point.text}</p>
                <details className="mt-1">
                  <summary className="cursor-pointer text-slate-600">Based on {point.facts.length === 1 ? "1 fact" : `${point.facts.length} facts`}</summary>
                  <ul className="mt-1 space-y-1 border-l-2 border-slate-200 pl-3 text-slate-700">
                    {point.facts.map((factId) => facts.get(factId)).map((fact) => fact && (
                      <li key={fact.id}>{fact.text} {fact.href && <Link href={fact.href} className={linkClass}>Open</Link>}</li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
