import { z } from "zod";
import { AlertTable } from "@/components/records";
import { Card, options, PageTitle, primaryButton, Select } from "@/components/ui";
import { alertRules, alertStatuses, ruleLabel } from "@/lib/alerts";
import { requireRole } from "@/lib/auth";
import { number } from "@/lib/format";
import { listAlerts, listCompanies } from "@/lib/records";

const schema = z.object({
  status: z.enum([...alertStatuses, "all"]).catch("open"), rule: z.enum(alertRules).optional().catch(undefined),
  company: z.uuid().optional().catch(undefined),
});

export default async function AlertsPage({ searchParams }: PageProps<"/alerts">) {
  await requireRole();
  const filters = schema.parse(await searchParams);
  const [companies, alerts] = await Promise.all([
    listCompanies(), listAlerts({ ...filters, status: filters.status === "all" ? undefined : filters.status }),
  ]);
  return (
    <>
      <PageTitle title="Alerts" detail="Raised from posted transactions and failed attempts, and recalculated after every import." />
      <Card>
        <form key={JSON.stringify(filters)} className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Status" name="status" defaultValue={filters.status}
            choices={[...options(alertStatuses.slice(0, 3)), { value: "cleared", label: "Cleared (no longer applies)" }, { value: "all", label: "All" }]} />
          <Select label="Company" name="company" choices={companies.map((row) => ({ value: row.id, label: row.name }))} placeholder="All companies" defaultValue={filters.company ?? ""} />
          <Select label="Type" name="rule" choices={alertRules.map((rule) => ({ value: rule, label: ruleLabel[rule] }))} placeholder="All types" defaultValue={filters.rule ?? ""} />
          <div><button className={primaryButton}>Apply</button></div>
        </form>
      </Card>
      <Card title={`${number(alerts.count)} ${alerts.count === 1 ? "alert" : "alerts"}`}>
        <AlertTable alerts={alerts.rows} companies={companies} empty="No alerts match these filters." />
        {alerts.count > alerts.rows.length && <p className="mt-3 text-sm text-slate-600">Showing the newest {number(alerts.rows.length)}. Use the filters to see the others.</p>}
      </Card>
    </>
  );
}
