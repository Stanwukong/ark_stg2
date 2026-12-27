import { PortalNav } from "@/components/portal-nav";
import { requireRole } from "@/lib/auth";
import { label } from "@/lib/format";
import { PortalShell } from "./shell";

const links: [string, string][] = [["/", "Overview"]];

export default async function PortalLayout({ children }: LayoutProps<"/">) {
  const profile = await requireRole();
  return (
    <PortalShell user={profile.full_name} role={label(profile.role)} nav={<PortalNav home="/" links={links} />}>
      {children}
    </PortalShell>
  );
}
