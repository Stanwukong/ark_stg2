import { PortalNav } from "@/components/portal-nav";
import { requireRole, staff } from "@/lib/auth";
import { label } from "@/lib/format";
import { PortalShell } from "./shell";

const everyone: [string, string][] = [["/", "Overview"]];
const staffOnly: [string, string][] = [["/imports", "Imports"], ["/review", "Review"]];

export default async function PortalLayout({ children }: LayoutProps<"/">) {
  const profile = await requireRole();
  const links = staff.includes(profile.role) ? [...everyone, ...staffOnly] : everyone;
  return (
    <PortalShell user={profile.full_name} role={label(profile.role)} nav={<PortalNav home="/" links={links} />}>
      {children}
    </PortalShell>
  );
}
