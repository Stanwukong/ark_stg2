-- Stores and posts one import. Everything happens in one database transaction, so an import
-- succeeds or fails as a whole. Repeating an import adds no transactions.

create function private.require_staff() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_staff() then
    raise exception 'Only an administrator or officer can do this' using errcode = '42501';
  end if;
end $$;

create function private.naira(amount numeric) returns text
language sql immutable set search_path = '' as
$$ select 'NGN ' || to_char(amount, 'FM999,999,999,999,999,990.00') $$;

create function public.import_emails(p_file_name text, p_format public.file_format, p_file_sha256 text, p_emails jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch uuid;
  item record;
  mail record;
  x record;
  mail_id uuid;
  account public.accounts;
  existing public.transactions;
  result public.email_outcome;
  why text;
  tx uuid;
  differences text[];
begin
  perform private.require_staff();
  if jsonb_typeof(p_emails) is distinct from 'array' or jsonb_array_length(p_emails) = 0 then
    raise exception 'The file contains no emails';
  end if;
  -- One import at a time, so two cannot post the same reference.
  perform pg_advisory_xact_lock(hashtext('import_emails'));

  insert into public.import_batches (file_name, format, file_sha256)
  values (p_file_name, p_format, p_file_sha256) returning id into batch;

  for item in select value, ordinality from jsonb_array_elements(p_emails) with ordinality order by ordinality loop
    select * into mail from jsonb_to_record(item.value -> 'email') as m(
      fingerprint text, source text, message_id text, sender text, recipient text, subject text,
      sent_at timestamptz, content_type text, body text);
    insert into public.raw_emails
      (fingerprint, first_batch_id, source, message_id, sender, recipient, subject, sent_at, content_type, body)
    values (mail.fingerprint, batch, mail.source, mail.message_id, mail.sender, mail.recipient, mail.subject,
      mail.sent_at, mail.content_type, mail.body)
    on conflict (fingerprint) do nothing;
    select id into strict mail_id from public.raw_emails where fingerprint = mail.fingerprint;

    -- amount and balance stay unrounded here, so that extra decimals are refused and not lost.
    select * into x from jsonb_to_record(item.value -> 'extraction') as e(
      outcome public.email_outcome, reason text, fields jsonb, bank text, suffix text, reference text,
      type public.transaction_type, amount numeric, occurred_at timestamptz, reported_balance numeric,
      description text, counterparty text, category text);
    result := x.outcome;
    why := x.reason;
    tx := null;
    account := null;
    existing := null;
    if x.amount <> round(x.amount, 2) or x.reported_balance <> round(x.reported_balance, 2) then
      raise exception 'Email % has an amount with more than two decimal places', item.ordinality;
    end if;

    if x.suffix is not null then
      select * into account from public.accounts a where a.bank = x.bank and a.suffix = x.suffix;
      if account.id is null then
        result := 'unknown_sender_or_account';
        why := format('No account ending %s is registered at %s.', x.suffix, x.bank);
      end if;
    end if;

    if result is null and x.occurred_at < account.opening_on::timestamp at time zone 'Africa/Lagos' then
      result := 'needs_review';
      why := format('The transaction is dated before the account''s opening balance of %s.', to_char(account.opening_on, 'FMDD Mon YYYY'));
    end if;

    if result is null then
      select * into existing from public.transactions t where t.account_id = account.id and t.reference = x.reference;
      if existing.id is null then
        insert into public.transactions (company_id, account_id, reference, type, amount, occurred_at,
          description, counterparty, category, reported_balance)
        values (account.company_id, account.id, x.reference, x.type, x.amount, x.occurred_at,
          x.description, x.counterparty, coalesce(x.category, 'Uncategorised'), x.reported_balance)
        returning id into tx;
        result := 'posted';
      else
        tx := existing.id;
        differences := array_remove(array[
          case when existing.amount <> x.amount then format('amount %s, posted as %s', private.naira(x.amount), private.naira(existing.amount)) end,
          case when existing.type <> x.type then format('%s, posted as %s', x.type, existing.type) end,
          case when existing.occurred_at <> x.occurred_at then format('time %s, posted as %s',
            to_char(x.occurred_at at time zone 'Africa/Lagos', 'FMDD Mon YYYY HH24:MI'),
            to_char(existing.occurred_at at time zone 'Africa/Lagos', 'FMDD Mon YYYY HH24:MI')) end,
          case when lower(existing.description) <> lower(x.description) then format('description "%s", posted as "%s"', x.description, existing.description) end,
          case when existing.reported_balance <> x.reported_balance then format('balance %s, posted with %s',
            private.naira(x.reported_balance), private.naira(existing.reported_balance)) end
        ], null);
        if cardinality(differences) = 0 then
          result := 'duplicate';
        else
          result := 'conflicting_reference';
          why := format('%s is already posted with different details: %s.', x.reference, array_to_string(differences, '; '));
        end if;
      end if;
      if result in ('posted', 'duplicate') then
        insert into public.transaction_emails (email_id, transaction_id) values (mail_id, tx) on conflict (email_id) do nothing;
      end if;
    end if;

    insert into public.extraction_outcomes
      (batch_id, position, email_id, outcome, reason, fields, account_id, reference, type, amount, occurred_at, transaction_id)
    values (batch, item.ordinality, mail_id, result, why, coalesce(x.fields, '{}'), account.id, x.reference, x.type,
      x.amount, x.occurred_at, tx);
  end loop;
  return batch;
end $$;

create view public.import_counts with (security_invoker = true) as
select batch_id, outcome, count(*)::int as emails
from public.extraction_outcomes group by batch_id, outcome;

-- Held emails, once each, with their latest result. An email that has since been posted drops out.
create view public.review_queue with (security_invoker = true) as
select latest.*, r.note, r.reviewed_by, r.reviewed_at
from (
  select distinct on (o.email_id) o.email_id, o.outcome, o.reason, o.fields, o.account_id, o.reference, o.type,
    o.amount, o.occurred_at, o.transaction_id, b.id as batch_id, b.created_at as imported_at,
    e.sender, e.subject, e.sent_at
  from public.extraction_outcomes o
  join public.import_batches b on b.id = o.batch_id
  join public.raw_emails e on e.id = o.email_id
  order by o.email_id, b.created_at desc, o.position desc
) latest
left join public.email_reviews r on r.email_id = latest.email_id
where latest.outcome in ('conflicting_reference', 'missing_or_invalid_amount', 'invalid_date', 'unknown_sender_or_account', 'needs_review');

create function public.close_review(p_email_id uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_staff();
  if length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Write a note before closing this email';
  end if;
  if not exists (select 1 from public.review_queue where email_id = p_email_id and reviewed_at is null) then
    raise exception 'This email is not waiting for review';
  end if;
  insert into public.email_reviews (email_id, note) values (p_email_id, trim(p_note));
end $$;

revoke all on function private.require_staff(), private.naira(numeric), public.close_review(uuid, text),
  public.import_emails(text, public.file_format, text, jsonb) from public, anon, authenticated;
grant execute on function public.close_review(uuid, text),
  public.import_emails(text, public.file_format, text, jsonb) to authenticated;
revoke all on public.import_counts, public.review_queue from public, anon, authenticated;
grant select on public.import_counts, public.review_queue to authenticated, service_role;
