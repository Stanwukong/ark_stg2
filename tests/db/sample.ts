import type { TestDb } from "./harness";

/**
 * Adds one of every kind of record to each company, plus an email that matches neither.
 * Every text value holds the company's marker, so a leak shows up in any table or column.
 */
export async function addSampleRecords(t: TestDb) {
  const one = async (sql: string, params: unknown[] = []) => (await t.admin(sql, params))[0].id as string;
  const officer = await one("select id from auth.users where email = 'officer@monitoring.example'");
  const batch = await one(
    "insert into public.import_batches (file_name, format, file_sha256, created_by) values ('MARK-BATCH', 'mbox', repeat('0', 64), $1) returning id", [officer]);
  const email = (mark: string, digit: string) => one(
    `insert into public.raw_emails (fingerprint, first_batch_id, source, message_id, body)
     values (repeat($2, 64), $3, $1, $1, $1) returning id`, [mark, digit, batch]);

  const result: Record<string, { company: string; transaction: string; alert: string }> = {};
  let position = 0;
  for (const [mark, name, digit] of [["MARK-ALPHA", "Alpha Commodities", "a"], ["MARK-HORIZON", "Horizon Trading", "b"]]) {
    const company = await one("select id from public.companies where name = $1", [name]);
    const account = await one("select id from public.accounts where company_id = $1", [company]);
    const posted = await email(mark, digit);
    const failed = await email(mark, digit === "a" ? "c" : "d");
    const transaction = await one(
      `insert into public.transactions (company_id, account_id, reference, type, amount, occurred_at, description)
       values ($1, $2, $3, 'debit', 100, '2026-12-22T10:00+01', $3) returning id`, [company, account, mark]);
    await t.admin("insert into public.transaction_emails values ($1, $2)", [posted, transaction]);
    await t.admin(
      `insert into public.extraction_outcomes (batch_id, position, email_id, outcome, reason, account_id, transaction_id)
       values ($1, $2, $3, 'posted', $7, $5, $6), ($1, $2 + 1, $4, 'failed', $7, $5, null)`,
      [batch, position + 1, posted, failed, account, transaction, mark]);
    position += 2;
    const alert = await one(
      `insert into public.alerts (company_id, account_id, rule, trigger_key, trigger_transaction_id, starts_at, facts_hash)
       values ($1, $2, 'large_outgoing', $3, $4, now(), $3) returning id`, [company, account, mark, transaction]);
    await t.admin(
      `insert into public.alerts (company_id, account_id, rule, trigger_key, email_id, starts_at, facts_hash)
       values ($1, $2, 'failed_debit', $3, $4, now(), $3)`, [company, account, mark, failed]);
    await t.admin("insert into public.alert_transactions values ($1, $2, $3)", [alert, transaction, company]);
    await t.admin("insert into public.alert_notes (alert_id, body, author_id) values ($1, $2, $3)", [alert, mark, officer]);
    await t.admin(
      `insert into public.ai_reports (company_id, facts, facts_hash, report, prompt_version, checks)
       values ($1, '{}', $2, '{}', '1', '{}')`, [company, mark]);
    result[mark] = { company, transaction, alert };
  }
  const unmatched = await email("MARK-UNMATCHED", "e");
  await t.admin(
    `insert into public.extraction_outcomes (batch_id, position, email_id, outcome, reason)
     values ($1, 99, $2, 'unknown_sender_or_account', 'MARK-UNMATCHED')`, [batch, unmatched]);
  await t.admin("insert into public.email_reviews (email_id, note, reviewed_by) values ($1, 'MARK-UNMATCHED', $2)", [unmatched, officer]);
  await t.admin("insert into public.ai_requests (user_id, kind) values ($1, 'report')", [officer]);
  return { alpha: result["MARK-ALPHA"], horizon: result["MARK-HORIZON"] };
}
