-- Tables, declarative integrity, append-only guards and the audit trail. Access is in the next migration.

create schema if not exists private;

create type public.user_role as enum ('admin', 'officer', 'viewer');
create type public.file_format as enum ('mbox', 'csv');
create type public.transaction_type as enum ('credit', 'debit');
create type public.email_outcome as enum (
  'posted', 'duplicate', 'conflicting_reference', 'missing_or_invalid_amount', 'invalid_date',
  'unknown_sender_or_account', 'failed', 'non_transaction', 'needs_review');
create type public.alert_rule as enum
  ('low_liquidity', 'large_outgoing', 'failed_debit', 'net_outflow', 'counterparty_concentration');
-- "cleared" means later data showed that the alert no longer applies. Its notes are kept.
create type public.alert_status as enum ('open', 'acknowledged', 'resolved', 'cleared');
create type public.ai_request_kind as enum ('report', 'question');

-- Companies and people -------------------------------------------------------

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  -- Both apply to each of the company's accounts. Exactly on the limit raises nothing.
  liquidity_floor numeric(18, 2) not null check (liquidity_floor >= 0),
  large_transfer_limit numeric(18, 2) not null check (large_transfer_limit > 0),
  created_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  bank text not null check (length(trim(bank)) > 0),
  suffix text not null check (suffix ~ '^[0-9]{4}$'),
  opening_balance numeric(18, 2) not null,
  -- The opening balance is as of the start of this day, in Nigerian time.
  opening_on date not null,
  created_at timestamptz not null default now(),
  unique (bank, suffix),
  unique (id, company_id)
);
create index on public.accounts (company_id);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null,
  full_name text not null check (length(trim(full_name)) > 0),
  created_at timestamptz not null default now()
);

-- Which companies a viewer can read. Admins and officers read them all.
create table public.company_access (
  user_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.companies (id),
  created_at timestamptz not null default now(),
  primary key (user_id, company_id)
);
create index on public.company_access (company_id);

-- Emails ---------------------------------------------------------------------

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  format public.file_format not null,
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- One row for each distinct email, whichever file or format it arrived in.
create table public.raw_emails (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique check (fingerprint ~ '^[0-9a-f]{64}$'),
  first_batch_id uuid not null references public.import_batches (id),
  source text not null, -- exactly as it appeared in the file
  message_id text,
  sender text,
  recipient text,
  subject text,
  sent_at timestamptz,
  content_type text,
  body text not null, -- decoded, still including any HTML
  created_at timestamptz not null default now()
);
create index on public.raw_emails (first_batch_id);

-- Transactions ---------------------------------------------------------------

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  account_id uuid not null,
  reference text not null check (reference <> '' and reference = upper(trim(reference))),
  type public.transaction_type not null,
  amount numeric(18, 2) not null check (amount > 0),
  occurred_at timestamptz not null,
  description text,
  counterparty text,
  category text not null default 'Uncategorised',
  reported_balance numeric(18, 2), -- what the bank said, never what we calculated
  created_at timestamptz not null default now(),
  -- An account belongs to one bank, so this is bank, account and reference.
  unique (account_id, reference),
  unique (id, company_id),
  foreign key (account_id, company_id) references public.accounts (id, company_id)
);
create index on public.transactions (account_id, occurred_at, reference);
create index on public.transactions (company_id, occurred_at desc);

-- An email reports at most one transaction. A transaction can have many emails.
create table public.transaction_emails (
  email_id uuid primary key references public.raw_emails (id),
  transaction_id uuid not null references public.transactions (id)
);
create index on public.transaction_emails (transaction_id);

-- One row for each appearance of an email in a file.
create table public.extraction_outcomes (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.import_batches (id),
  position int not null check (position > 0),
  email_id uuid not null references public.raw_emails (id),
  outcome public.email_outcome not null,
  reason text,
  fields jsonb not null default '{}', -- text as found in the email
  account_id uuid references public.accounts (id),
  reference text,
  type public.transaction_type,
  amount numeric(18, 2),
  occurred_at timestamptz,
  -- The transaction this email posted, repeated or conflicted with.
  transaction_id uuid references public.transactions (id),
  unique (batch_id, position),
  check ((outcome in ('posted', 'duplicate', 'conflicting_reference')) = (transaction_id is not null)),
  check (outcome in ('posted', 'duplicate') or length(trim(coalesce(reason, ''))) > 0)
);
create index on public.extraction_outcomes (email_id);
create index on public.extraction_outcomes (account_id);
create index on public.extraction_outcomes (transaction_id);

-- An officer's note that closes a held email.
create table public.email_reviews (
  email_id uuid primary key references public.raw_emails (id),
  note text not null check (length(trim(note)) > 0),
  reviewed_by uuid not null references auth.users (id) default auth.uid(),
  reviewed_at timestamptz not null default now()
);

-- Alerts ---------------------------------------------------------------------

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  account_id uuid,
  rule public.alert_rule not null,
  trigger_key text not null, -- what makes this alert distinct within its rule
  trigger_transaction_id uuid,
  email_id uuid references public.raw_emails (id), -- the proof when nothing was posted
  starts_at timestamptz not null,
  ends_at timestamptz,
  measured_value numeric(18, 2),
  threshold_value numeric(18, 2),
  facts_hash text not null, -- a resolved alert reopens when this changes
  status public.alert_status not null default 'open',
  status_by uuid references auth.users (id), -- null when set by a recalculation
  status_at timestamptz not null default now(),
  resolution_note text,
  created_at timestamptz not null default now(),
  unique (id, company_id),
  foreign key (account_id, company_id) references public.accounts (id, company_id),
  foreign key (trigger_transaction_id, company_id) references public.transactions (id, company_id),
  check (status <> 'resolved' or length(trim(coalesce(resolution_note, ''))) > 0)
);
create unique index one_current_alert_per_trigger on public.alerts (company_id, rule, trigger_key)
  where status <> 'cleared';
create index on public.alerts (account_id);
create index on public.alerts (trigger_transaction_id);
create index on public.alerts (email_id);

create table public.alert_transactions (
  alert_id uuid not null,
  transaction_id uuid not null,
  company_id uuid not null, -- proves that the alert and the transaction share a company
  primary key (alert_id, transaction_id),
  foreign key (alert_id, company_id) references public.alerts (id, company_id),
  foreign key (transaction_id, company_id) references public.transactions (id, company_id)
);
create index on public.alert_transactions (transaction_id);

create table public.alert_notes (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.alerts (id),
  body text not null check (length(trim(body)) > 0),
  author_id uuid not null references auth.users (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.alert_notes (alert_id);

-- AI -------------------------------------------------------------------------

create table public.ai_reports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  facts jsonb not null, -- everything the model was given
  facts_hash text not null, -- a report is out of date when the current facts differ
  report jsonb not null,
  model text, -- null when the summary was written by code
  prompt_version text not null,
  checks jsonb not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index on public.ai_reports (company_id, created_at desc);

-- Counts towards the daily limit.
create table public.ai_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id),
  kind public.ai_request_kind not null,
  created_at timestamptz not null default now()
);
create index on public.ai_requests (created_at);

-- Audit and guards -----------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid, -- null for system jobs; no foreign key, so history outlives the account
  action text not null,
  table_name text not null,
  record_id text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_log (table_name, record_id);
create index on public.audit_log (created_at desc);

-- A row here marks the database as a demo, which is what allows the demo reset.
create table private.demo_environment (only_row boolean primary key default true check (only_row));

-- Applies to every role, including the service role.
create function private.block_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'TRUNCATE' and exists (select 1 from private.demo_environment) then
    return null;
  end if;
  raise exception '% is append-only', tg_table_name;
end $$;

create function private.write_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
begin
  if old_row = new_row then
    return null;
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'user_id', row_data ->> 'email_id'), old_row, new_row);
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['import_batches', 'raw_emails', 'extraction_outcomes', 'transactions',
    'transaction_emails', 'email_reviews', 'alert_notes', 'ai_reports', 'ai_requests', 'audit_log'] loop
    execute format('create trigger append_only before update or delete on public.%I
      for each row execute function private.block_change()', t);
    execute format('create trigger no_truncate before truncate on public.%I
      for each statement execute function private.block_change()', t);
  end loop;
  -- Emails, outcomes and transactions are append-only, so they are their own history.
  foreach t in array array['companies', 'accounts', 'profiles', 'company_access', 'import_batches',
    'email_reviews', 'alerts', 'alert_notes'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
      for each row execute function private.write_audit()', t);
  end loop;
end $$;
