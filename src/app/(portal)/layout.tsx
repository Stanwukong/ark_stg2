import { PortalNav } from "@/components/portal-nav";
import { requireRole, staff } from "@/lib/auth";
import { label } from "@/lib/format";
import { PortalShell } from "./shell";

const everyone: [string, string][] = [["/", "Overview"], ["/alerts", "Alerts"], ["/transactions", "Transactions"]];
const staffOnly: [string, string][] = [["/imports", "Imports"], ["/review", "Review"]];
const adminOnly: [string, string][] = [["/settings", "Alert limits"]];

export default async function PortalLayout({ children }: LayoutProps<"/">) {
  const profile = await requireRole();
  const links = [...everyone, ...(staff.includes(profile.role) ? staffOnly : []), ...(profile.role === "admin" ? adminOnly : [])];
  return (
    <PortalShell user={profile.full_name} role={label(profile.role)} nav={<PortalNav home="/" links={links} />}>
      {children}
    </PortalShell>
  );
}
