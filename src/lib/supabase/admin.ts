import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "@/lib/env";

/** Bypasses RLS. Only for trusted server jobs: the demo reset, and saving an AI report that code has checked. */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("Missing environment variable SUPABASE_SECRET_KEY. See .env.example.");
  return createClient(supabaseUrl(), key, { auth: { persistSession: false, autoRefreshToken: false } });
}
