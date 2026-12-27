import { z } from "zod";
import { read } from "@/lib/query";
import { createClient } from "@/lib/supabase/server";

// Loaders for the pages. They take no user or role: RLS returns only what the reader may see.

/** Outcomes in the order they are listed, best first. */
export const outcomes = ["posted", "duplicate", "conflicting_reference", "missing_or_invalid_amount", "invalid_date",
  "unknown_sender_or_account", "needs_review", "failed", "non_transaction"] as const;
export type Outcome = (typeof outcomes)[number];
export const outcomeLabel: Record<Outcome, string> = {
  posted: "Posted", duplicate: "Duplicate", conflicting_reference: "Conflicting reference", missing_or_invalid_amount: "Missing or invalid amount",
  invalid_date: "Invalid date", unknown_sender_or_account: "Unknown sender or account", needs_review: "Needs review",
  failed: "Failed attempt", non_transaction: "Not a transaction",
};

type Batch = { id: string; file_name: string; format: string; created_at: string; counts: { outcome: Outcome; emails: number }[] };
export type Held = {
  email_id: string; outcome: Outcome; reason: string; reference: string | null; sender: string | null; subject: string | null;
  sent_at: string | null; note: string | null; reviewed_at: string | null;
};
type EmailOutcome = {
  id: string; outcome: Outcome; reason: string | null; fields: Record<string, string>; position: number; transaction_id: string | null;
  batch: { file_name: string; created_at: string } | null;
};
export type Email = {
  id: string; message_id: string | null; sender: string | null; recipient: string | null; subject: string | null;
  sent_at: string | null; content_type: string | null; body: string; source: string;
};

/** False for text that is not an ID, so a mistyped address shows "not found" and not an error. */
export const isId = (value: string) => z.uuid().safeParse(value).success;

export async function listBatches(id?: string) {
  const db = await createClient();
  const batches = db.from("import_batches").select("id, file_name, format, created_at").order("created_at", { ascending: false }).limit(20);
  const rows = await read<Omit<Batch, "counts">[]>(id ? batches.eq("id", id) : batches);
  const counts = await read<{ batch_id: string; outcome: Outcome; emails: number }[]>(
    db.from("import_counts").select("batch_id, outcome, emails").in("batch_id", rows.map((row) => row.id)));
  return rows.map((row): Batch => ({ ...row, counts: counts.filter((count) => count.batch_id === row.id) }));
}

export async function listNotPosted(batchId: string) {
  const db = await createClient();
  return read<{ id: string; position: number; email_id: string; outcome: Outcome; reason: string | null; reference: string | null; email: { subject: string | null } }[]>(
    db.from("extraction_outcomes").select("id, position, email_id, outcome, reason, reference, email:raw_emails(subject)")
      .eq("batch_id", batchId).neq("outcome", "posted").order("position").limit(500));
}

export async function listHeld() {
  const db = await createClient();
  return read<Held[]>(db.from("review_queue")
    .select("email_id, outcome, reason, reference, sender, subject, sent_at, note, reviewed_at")
    .order("imported_at", { ascending: false }).order("email_id").limit(500));
}

export async function getEmail(id: string) {
  const db = await createClient();
  const [email, results, held] = await Promise.all([
    read<Email | null>(db.from("raw_emails").select("id, message_id, sender, recipient, subject, sent_at, content_type, body, source").eq("id", id).maybeSingle()),
    read<EmailOutcome[]>(db.from("extraction_outcomes")
      .select("id, outcome, reason, fields, position, transaction_id, batch:import_batches(file_name, created_at)").eq("email_id", id).limit(100)),
    read<Held | null>(db.from("review_queue").select("email_id, outcome, reason, reference, sender, subject, sent_at, note, reviewed_at").eq("email_id", id).maybeSingle()),
  ]);
  if (!email) return null;
  const time = (row: EmailOutcome) => row.batch?.created_at ?? "";
  results.sort((a, b) => time(b).localeCompare(time(a)) || b.position - a.position);
  return { email, results, held };
}

export type Limits = {
  id: string; name: string; liquidity_floor: string; large_transfer_limit: string; net_outflow_days: number; concentration_limit_pct: string;
};

export async function listLimits() {
  const db = await createClient();
  return read<Limits[]>(db.from("companies")
    .select("id, name, liquidity_floor::text, large_transfer_limit::text, net_outflow_days, concentration_limit_pct::text").order("name"));
}
