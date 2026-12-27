import { Card, PageTitle } from "@/components/ui";
import { requireRole } from "@/lib/auth";

export default async function OverviewPage() {
  await requireRole();
  return (
    <>
      <PageTitle title="Overview" />
      <Card><p className="text-sm text-slate-600">No bank emails have been imported yet.</p></Card>
    </>
  );
}
