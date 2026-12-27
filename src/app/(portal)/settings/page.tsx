import { ActionForm } from "@/components/action-form";
import { Card, Field, FormGrid, PageTitle } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { listLimits } from "@/lib/records";
import { saveLimits } from "./actions";

export default async function SettingsPage() {
  await requireRole("admin");
  const companies = await listLimits();
  return (
    <>
      <PageTitle title="Alert limits" detail="A change applies straight away to all of the company's transactions, including past ones. Every failed debit also raises an alert, and has no limit to set." />
      {companies.map((company) => (
        <Card key={company.id} title={company.name}>
          <ActionForm action={saveLimits} submit="Save limits" keepValues>
            <input type="hidden" name="company_id" value={company.id} />
            <FormGrid>
              <Field label="Balance floor (₦)" name="liquidity_floor" inputMode="decimal" required defaultValue={company.liquidity_floor}
                hint="One alert for each period when an account's estimated balance is below this. Exactly this amount raises nothing." />
              <Field label="Large payment limit (₦)" name="large_transfer_limit" inputMode="decimal" required defaultValue={company.large_transfer_limit}
                hint="One alert for each debit above this. Exactly this amount raises nothing." />
              <Field label="Days of net outflow in a row" name="net_outflow_days" inputMode="numeric" required defaultValue={company.net_outflow_days}
                hint="An alert when more money leaves than arrives for at least this many days in a row. A day without transactions ends the run." />
              <Field label="Share paid to one counterparty (%)" name="concentration_limit_pct" inputMode="decimal" required defaultValue={company.concentration_limit_pct}
                hint="An alert when one named counterparty receives more than this share of all money paid out. Exactly this share raises nothing." />
            </FormGrid>
          </ActionForm>
        </Card>
      ))}
    </>
  );
}
