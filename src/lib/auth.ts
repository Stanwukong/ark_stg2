import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "officer" | "viewer";
/** Roles that see every company. Viewers see only the companies assigned to them. */
export const staff: readonly Role[] = ["admin", "officer"];

export const getProfile = cache(async () => {
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  // An outage is not a sign-out: show the retry page rather than the login page.
  if (isAuthRetryableFetchError(authError)) {
    throw new Error("Could not check your session", { cause: authError });
  }
  if (!auth) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, full_name")
    .eq("id", auth.claims.sub)
    .maybeSingle<{ id: string; role: Role; full_name: string }>();
  if (error) throw new Error("Could not load your profile", { cause: error });
  return data;
});

/** Call in every page and server action, not only in layouts. With no roles, any signed-in user passes. */
export async function requireRole(...roles: readonly Role[]) {
  const profile = await getProfile();
  if (!profile) redirect("/login");
  if (roles.length > 0 && !roles.includes(profile.role)) redirect("/");
  return profile;
}
