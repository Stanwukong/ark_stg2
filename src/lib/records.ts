import { createHash } from "node:crypto";
import { z } from "zod";
import type { Report } from "@/lib/ai/check";
import type { CompanyFacts, Fact } from "@/lib/ai/facts";
import type { AlertRule, AlertStatus } from "@/lib/alerts";
import { read } from "@/lib/query";
import { likePattern, type Filters } from "@/lib/register";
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

// Amounts are read as text, because a JavaScript number cannot hold every amount exactly.

export type Company = { id: string; name: string };
export type Account = {
  account_id: string; company_id: string; company: string; bank: string; suffix: string; opening_on: string; opening_balance: string;
  transactions: number; inflow: string; outflow: string; net: string; estimated_balance: string; last_transaction_at: string | null;
  lowest_balance: string | null; reported_balance: string | null; reported_at: string | null; liquidity_floor: string; below_floor: boolean;
  company_open_alerts: number;
};
export type Totals = {
  transactions: number; credits: number; debits: number; inflow: string; outflow: string; net: string; estimated_balance: string;
  reported_balances: number; balance_mismatches: number; postings_below_floor: number;
};
export type Day = { day: string; inflow: string; outflow: string; net: string; transactions: number };
export type Posting = {
  id: string; company_id: string; company: string; account_id: string; bank: string; suffix: string; reference: string; type: "credit" | "debit";
  amount: string; occurred_at: string; description: string | null; counterparty: string | null; category: string;
  day: string; reported_balance: string | null; estimated_balance: string; balance_difference: string | null; below_floor: boolean; emails: number;
};
export type Alert = {
  id: string; company_id: string; account_id: string | null; rule: AlertRule; email_id: string | null; starts_at: string; ends_at: string | null;
  measured_value: string | null; threshold_value: string | null; status: AlertStatus; status_by: string | null; status_at: string;
  resolution_note: string | null; counterparty: string | null; transactions: number; notes: number;
};
const accountColumns = `account_id, company_id, company, bank, suffix, opening_on, opening_balance::text, transactions, inflow::text, outflow::text, net::text,
  estimated_balance::text, last_transaction_at, lowest_balance::text, reported_balance::text, reported_at, liquidity_floor::text, below_floor, company_open_alerts`;
const postingColumns = `id, company_id, company, account_id, bank, suffix, reference, type, amount::text, occurred_at, day, description, counterparty, category,
  reported_balance::text, estimated_balance::text, balance_difference::text, below_floor, emails`;
const alertColumns = `id, company_id, account_id, rule, email_id, starts_at, ends_at, measured_value::text, threshold_value::text, status, status_by,
  status_at, resolution_note, counterparty, transactions, notes`;

export async function listCompanies() {
  const db = await createClient();
  return read<Company[]>(db.from("companies").select("id, name").order("name"));
}

/** Everything a dashboard shows, for one company or for all that the reader can see. */
export async function getDashboard(companyId?: string) {
  const db = await createClient();
  const accounts = db.from("account_overview").select(accountColumns).order("company").order("bank").order("suffix");
  const totals = db.from("position_totals").select(`transactions, credits, debits, inflow::text, outflow::text, net::text, estimated_balance::text,
    reported_balances, balance_mismatches, postings_below_floor`);
  const days = db.from("daily_totals").select("day, inflow::text, outflow::text, net::text, transactions").order("day", { ascending: false }).limit(60);
  const [accountRows, totalRow, dayRows, recent, alerts] = await Promise.all([
    read<Account[]>(companyId ? accounts.eq("company_id", companyId) : accounts),
    read<Totals | null>((companyId ? totals.eq("company_id", companyId) : totals.is("company_id", null)).maybeSingle()),
    read<Day[]>(companyId ? days.eq("company_id", companyId) : days.is("company_id", null)),
    listPostings({ q: "", page: 1, company: companyId }, 10),
    listAlerts({ status: "open", company: companyId }, 5),
  ]);
  return { accounts: accountRows, totals: totalRow, days: dayRows.reverse(), recent: recent.rows, alerts };
}

/** An account's estimated balance after each of its latest 1,000 transactions, oldest first. */
export async function balanceHistory(accountId: string) {
  const db = await createClient();
  const rows = await read<{ reference: string; occurred_at: string; estimated_balance: string }[]>(
    db.from("account_ledger").select("reference, occurred_at, estimated_balance::text").eq("account_id", accountId)
      .order("position", { ascending: false }).limit(1000));
  return rows.reverse();
}

/** Transactions where the bank's balance and ours differ. */
export async function listMismatches(companyId: string) {
  const db = await createClient();
  return read<(Posting & { balance_difference: string })[]>(db.from("transaction_register").select(postingColumns)
    .eq("company_id", companyId).neq("balance_difference", 0).order("occurred_at", { ascending: false }).order("reference").limit(20));
}

/** One page of the register with the totals of every match. A page past the end becomes the last page. */
export async function listPostings(filters: Filters, size: number) {
  const db = await createClient();
  const search = filters.q ? likePattern(filters.q) : null;
  const totals = await read<{ transactions: number; inflow: string; outflow: string }>(db.rpc("register_totals", {
    p_search: search, p_company: filters.company ?? null, p_account: filters.account ?? null, p_type: filters.type ?? null,
    p_category: filters.category ?? null, p_from: filters.from ?? null, p_to: filters.to ?? null, p_min: filters.min ?? null, p_max: filters.max ?? null,
  }));
  const pages = Math.max(1, Math.ceil(totals.transactions / size));
  const page = Math.min(filters.page, pages);
  let query = db.from("transaction_register").select(postingColumns);
  if (search) query = query.ilike("search_text", search);
  if (filters.company) query = query.eq("company_id", filters.company);
  if (filters.account) query = query.eq("account_id", filters.account);
  if (filters.type) query = query.eq("type", filters.type);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.from) query = query.gte("day", filters.from);
  if (filters.to) query = query.lte("day", filters.to);
  if (filters.min) query = query.gte("amount", filters.min);
  if (filters.max) query = query.lte("amount", filters.max);
  if (filters.sort === "largest") query = query.order("amount", { ascending: false });
  const rows = totals.transactions === 0 ? [] : await read<Posting[]>(query
    .order("occurred_at", { ascending: false }).order("reference", { ascending: false }).order("id")
    .range((page - 1) * size, page * size - 1));
  return { rows, totals, count: totals.transactions, page, pages };
}

export async function getPosting(id: string) {
  const db = await createClient();
  const posting = await read<Posting | null>(db.from("transaction_register").select(postingColumns).eq("id", id).maybeSingle());
  if (!posting) return null;
  type Source = { email: { id: string; subject: string | null; sender: string | null; sent_at: string | null; message_id: string | null } };
  type Conflict = { email_id: string; reason: string | null };
  const [sources, conflicts, links] = await Promise.all([
    read<Source[]>(db.from("transaction_emails").select("email:raw_emails(id, subject, sender, sent_at, message_id)").eq("transaction_id", id)),
    // Held emails belong to no company, so RLS returns these to staff only.
    read<Conflict[]>(db.from("extraction_outcomes").select("email_id, reason").eq("transaction_id", id).eq("outcome", "conflicting_reference")),
    read<{ alert_id: string }[]>(db.from("alert_transactions").select("alert_id").eq("transaction_id", id)),
  ]);
  const alerts = links.length === 0 ? [] : await read<Alert[]>(db.from("alert_overview").select(alertColumns)
    .in("id", links.map((link) => link.alert_id)).neq("status", "cleared").order("starts_at"));
  const emails = sources.map((row) => row.email).sort((a, b) => (a.sent_at ?? "").localeCompare(b.sent_at ?? ""));
  return { posting, emails, conflicts: [...new Map(conflicts.map((row) => [row.email_id, row])).values()], alerts };
}

export async function listAlerts(filters: { status?: AlertStatus; rule?: AlertRule; company?: string }, limit = 200) {
  const db = await createClient();
  let query = db.from("alert_overview").select(alertColumns, { count: "exact" });
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.rule) query = query.eq("rule", filters.rule);
  if (filters.company) query = query.eq("company_id", filters.company);
  const { data, count, error } = await query.order("starts_at", { ascending: false }).order("id").limit(limit);
  if (error) throw new Error(`Could not load alerts: ${error.message}`, { cause: error });
  return { rows: data as unknown as Alert[], count: count ?? 0 };
}

export async function getAlert(id: string) {
  const db = await createClient();
  const alert = await read<Alert | null>(db.from("alert_overview").select(alertColumns).eq("id", id).maybeSingle());
  if (!alert) return null;
  const [company, postings, notes] = await Promise.all([
    read<Company>(db.from("companies").select("id, name").eq("id", alert.company_id).single()),
    read<Posting[]>(db.from("alert_postings").select(postingColumns).eq("alert_id", id).order("occurred_at").order("reference").limit(500)),
    read<{ id: string; body: string; author_id: string; created_at: string }[]>(
      db.from("alert_notes").select("id, body, author_id, created_at").eq("alert_id", id).order("created_at")),
  ]);
  // Viewers cannot read staff profiles, so they see notes without a name.
  const people = [...new Set([alert.status_by, ...notes.map((note) => note.author_id)].filter((person) => person !== null))];
  const names = people.length === 0 ? [] : await read<{ id: string; full_name: string }[]>(db.from("profiles").select("id, full_name").in("id", people));
  const name = (person: string | null) => names.find((row) => row.id === person)?.full_name ?? null;
  return { alert, company, postings, statusBy: name(alert.status_by), notes: notes.map((note) => ({ ...note, author: name(note.author_id) })) };
}

export async function listAccounts() {
  const db = await createClient();
  return read<Account[]>(db.from("account_overview").select(accountColumns).order("company").order("bank").order("suffix"));
}

/** Everything the AI may see about a company, or null when the reader cannot see it. */
export async function getFacts(companyId: string) {
  const db = await createClient();
  const facts = await read<CompanyFacts | null>(db.rpc("company_facts", { p_company_id: companyId }));
  return facts && { facts, hash: createHash("sha256").update(JSON.stringify(facts)).digest("hex") };
}

export type SavedReport = {
  id: string; report: Report; facts: Fact[]; facts_hash: string; model: string | null; prompt_version: string; created_at: string;
};
export async function latestReport(companyId: string) {
  const db = await createClient();
  return read<SavedReport | null>(db.from("ai_reports").select("id, report, facts, facts_hash, model, prompt_version, created_at")
    .eq("company_id", companyId).order("created_at", { ascending: false }).limit(1).maybeSingle());
}
