import type { ReactNode } from "react";
import { signOut } from "@/app/login/actions";

export function PortalShell({ user, role, nav, children }: { user: string; role: string; nav: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <p className="font-semibold">Transaction Monitoring</p>
          <form action={signOut} className="flex items-center gap-3 text-sm">
            <span>{user}<span className="text-slate-600"> · {role}</span></span>
            <button className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-50">Sign out</button>
          </form>
        </div>
        {nav}
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8">{children}</main>
    </>
  );
}
