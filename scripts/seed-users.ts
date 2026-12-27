// Creates the demo logins. Their profiles and company access are added by supabase/seed.sql.
import { createClient } from "@supabase/supabase-js";
import { demoAccounts, demoEmail } from "../src/lib/demo.ts";

const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, SEED_PASSWORD: password } = process.env;
if (!url || !key || !password) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and SEED_PASSWORD in .env.local");
}
if (key.startsWith("sb_publishable_")) {
  throw new Error("SUPABASE_SECRET_KEY holds the publishable key. Use the secret key, which starts with sb_secret_.");
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

for (const { user } of demoAccounts) {
  const email = demoEmail(user);
  const { error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
  if (error && error.code !== "email_exists") throw error;
  console.log(error ? `${email} already exists` : `${email} created`);
}
