-- Balances are views, so they are never out of date. Alerts are rows, because they carry
-- notes and a status, so they are rebuilt after every import and threshold change.

alter table public.companies
  add column net_outflow_days int not null default 3 check (net_outflow_days between 2 and 31),
  add column concentration_limit_pct numeric(5, 2) not null default 20
    check (concentration_limit_pct > 0 and concentration_limit_pct <= 100);
grant update (net_outflow_days, concentration_limit_pct) on public.companies to authenticated;

-- Balances -------------------------------------------------------------------

-- Every transaction with the balance we estimate after it: by time, then reference.
create view public.account_ledger with (security_invoker = true) as
select l.*, l.estimated_balance < c.liquidity_floor as below_floor,
  l.reported_balance - l.estimated_balance as balance_difference -- null when the bank gave no balance
from (
  select t.id as transaction_id, t.company_id, t.account_id, t.reference, t.type, t.amount, t.occurred_at,
    (t.occurred_at at time zone 'Africa/Lagos')::date as day, t.reported_balance,
    a.opening_balance + sum(case t.type when 'credit' then t.amount else -t.amount end) over w as estimated_balance,
    row_number() over w as position
  from public.transactions t
  join public.accounts a on a.id = t.account_id
  window w as (partition by t.account_id order by t.occurred_at, t.reference collate "C"
    rows between unbounded preceding and current row)
) l
join public.companies c on c.id = l.company_id;

create view public.account_positions with (security_invoker = true) as
select a.id as account_id, a.company_id, a.opening_balance,
  count(l.transaction_id)::int as transactions,
  count(*) filter (where l.type = 'credit')::int as credits,
  count(*) filter (where l.type = 'debit')::int as debits,
  coalesce(sum(l.amount) filter (where l.type = 'credit'), 0.00) as inflow,
  coalesce(sum(l.amount) filter (where l.type = 'debit'), 0.00) as outflow,
  coalesce(sum(case l.type when 'credit' then l.amount else -l.amount end), 0.00) as net,
  a.opening_balance + coalesce(sum(case l.type when 'credit' then l.amount else -l.amount end), 0) as estimated_balance,
  max(l.occurred_at) as last_transaction_at,
  min(l.estimated_balance) as lowest_balance,
  (array_agg(l.reference order by l.estimated_balance, l.position))[1] as lowest_reference,
  (array_agg(l.reported_balance order by l.position desc) filter (where l.reported_balance is not null))[1] as reported_balance,
  (array_agg(l.reference order by l.position desc) filter (where l.reported_balance is not null))[1] as reported_reference,
  (array_agg(l.occurred_at order by l.position desc) filter (where l.reported_balance is not null))[1] as reported_at,
  count(l.reported_balance)::int as reported_balances,
  count(*) filter (where l.balance_difference <> 0)::int as balance_mismatches,
  count(*) filter (where l.below_floor)::int as postings_below_floor
from public.accounts a
left join public.account_ledger l on l.account_id = a.id
group by a.id;

-- One row for each account and day with transactions. The day is Nigerian.
create view public.daily_cash_flow with (security_invoker = true) as
select company_id, account_id, day,
  coalesce(sum(amount) filter (where type = 'credit'), 0.00) as inflow,
  coalesce(sum(amount) filter (where type = 'debit'), 0.00) as outflow,
  sum(case type when 'credit' then amount else -amount end) as net,
  count(*)::int as transactions,
  (array_agg(estimated_balance order by position desc))[1] as closing_balance
from public.account_ledger
group by company_id, account_id, day;

-- Alert rules ------------------------------------------------------------------

-- The alerts that a company's data calls for now. measured_value and threshold_value share a unit:
-- naira, or days for net_outflow, or per cent for counterparty_concentration.
create function private.expected_alerts(p_company_id uuid) returns table (
  rule public.alert_rule, trigger_key text, account_id uuid, trigger_transaction_id uuid, email_id uuid,
  starts_at timestamptz, ends_at timestamptz, measured_value numeric, threshold_value numeric,
  transaction_ids uuid[], facts_hash text)
language sql stable security definer set search_path = '' as $$
  with company as (select * from public.companies where id = p_company_id),
  ledger as (
    -- The count of rows at or above the floor stays the same through one stretch below it.
    select *, count(*) filter (where not below_floor) over (partition by account_id order by position) as stretch
    from public.account_ledger where company_id = p_company_id
  ),
  low as (
    select account_id, stretch, array_agg(transaction_id order by position) as ids, min(occurred_at) as starts_at,
      min(estimated_balance) as lowest
    from ledger where below_floor group by account_id, stretch
  ),
  outflow_days as (
    select day, day - (row_number() over (order by day))::int as run
    from (select day from public.daily_cash_flow where company_id = p_company_id group by day having sum(net) < 0) d
  ),
  runs as (
    select min(day) as first_day, max(day) as last_day, count(*) as days
    from outflow_days group by run having count(*) >= (select net_outflow_days from company)
  ),
  run_facts as (
    select r.days, min(l.occurred_at) as starts_at,
      array_agg(l.transaction_id order by l.occurred_at, l.reference collate "C", l.transaction_id) as ids,
      (select min(n.occurred_at) from ledger n where n.day > r.last_day) as ends_at
    from runs r join ledger l on l.day between r.first_day and r.last_day
    group by r.first_day, r.last_day, r.days
  ),
  payees as (
    select lower(counterparty) as name, sum(amount) as paid, min(occurred_at) as starts_at,
      array_agg(id order by occurred_at, reference collate "C", id) as ids
    from public.transactions where company_id = p_company_id and type = 'debit' and counterparty is not null
    group by lower(counterparty)
  ),
  total as (select sum(amount) as paid from public.transactions where company_id = p_company_id and type = 'debit'),
  failed as (
    -- A resent failure is the same attempt, so the first email for each reference stands for all.
    select distinct on (o.account_id, coalesce(o.reference, o.email_id::text))
      o.account_id, coalesce(o.reference, o.email_id::text) as name, o.email_id, o.amount,
      coalesce(o.occurred_at, e.sent_at, e.created_at) as starts_at
    from public.extraction_outcomes o
    join public.accounts a on a.id = o.account_id
    join public.import_batches b on b.id = o.batch_id
    join public.raw_emails e on e.id = o.email_id
    where a.company_id = p_company_id and o.outcome = 'failed' and o.type is distinct from 'credit'
    order by o.account_id, coalesce(o.reference, o.email_id::text), b.created_at, o.position
  )
  -- Low liquidity: one alert for each unbroken stretch below the floor.
  select 'low_liquidity'::public.alert_rule, ids[1]::text, account_id, ids[1], null::uuid, starts_at,
    (select min(l.occurred_at) from ledger l where l.account_id = low.account_id and l.stretch = low.stretch + 1 and not l.below_floor),
    lowest, (select liquidity_floor from company), ids, md5(ids::text || lowest::text)
  from low
  union all
  select 'large_outgoing', transaction_id::text, account_id, transaction_id, null, occurred_at, occurred_at, amount,
    (select large_transfer_limit from company), array[transaction_id], md5(transaction_id::text)
  from ledger where type = 'debit' and amount > (select large_transfer_limit from company)
  union all
  select 'failed_debit', account_id::text || ':' || name, account_id, null, email_id, starts_at, starts_at, amount, null,
    '{}'::uuid[], md5(name)
  from failed
  union all
  select 'net_outflow', ids[1]::text, null, ids[1], null, starts_at, ends_at, days,
    (select net_outflow_days from company), ids, md5(ids::text)
  from run_facts
  union all
  -- The share moves with every payment, so only this payee's own payments count as its facts.
  select 'counterparty_concentration', name, null, ids[1], null, starts_at, null, round(p.paid * 100 / t.paid, 2),
    (select concentration_limit_pct from company), ids, md5(ids::text)
  from payees p, total t where p.paid * 100 > (select concentration_limit_pct from company) * t.paid
$$;

-- Makes the stored alerts match the rules without losing notes or creating copies.
--   1. An alert with the same trigger is the same alert.
--   2. Otherwise an earlier cleared alert with the same trigger comes back.
--   3. Otherwise a stretch takes over the current alert that it overlaps, preferring one whose
--      trigger it contains, then the one that shares most transactions.
-- What is left over is cleared. A resolved alert reopens only when its facts change.
create function private.rebuild_alerts(p_company_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  want record;
  found_alert public.alerts;
  next_status public.alert_status;
  used uuid[] := '{}';
  done text[] := '{}';
begin
  -- The same lock as an import, so two rebuilds cannot overlap.
  perform pg_advisory_xact_lock(hashtext('import_emails'));

  for pass in 1..2 loop
    for want in select * from private.expected_alerts(p_company_id) e order by e.starts_at, e.rule, e.trigger_key loop
      continue when want.rule || ':' || want.trigger_key = any (done);
      found_alert := null;
      if pass = 1 then
        select * into found_alert from public.alerts a
        where a.company_id = p_company_id and a.rule = want.rule and a.trigger_key = want.trigger_key and a.status <> 'cleared';
        continue when found_alert.id is null;
      else
        select * into found_alert from public.alerts a
        where a.company_id = p_company_id and a.rule = want.rule and a.trigger_key = want.trigger_key and a.status = 'cleared'
          and not a.id = any (used)
        order by a.status_at desc, a.id limit 1;
        if found_alert.id is null then
          select a.* into found_alert from public.alerts a
          join public.alert_transactions l on l.alert_id = a.id
          where a.company_id = p_company_id and a.rule = want.rule and a.status <> 'cleared'
            and not a.id = any (used) and l.transaction_id = any (want.transaction_ids)
          group by a.id
          order by (a.trigger_transaction_id = any (want.transaction_ids)) desc, count(*) desc, a.created_at, a.id
          limit 1;
        end if;
      end if;

      if found_alert.id is null then
        insert into public.alerts (company_id, account_id, rule, trigger_key, trigger_transaction_id, email_id,
          starts_at, ends_at, measured_value, threshold_value, facts_hash)
        values (p_company_id, want.account_id, want.rule, want.trigger_key, want.trigger_transaction_id, want.email_id,
          want.starts_at, want.ends_at, want.measured_value, want.threshold_value, want.facts_hash)
        returning * into found_alert;
      else
        next_status := case
          when found_alert.status = 'cleared' and found_alert.resolution_note is not null
            and found_alert.facts_hash = want.facts_hash then 'resolved'
          when found_alert.status = 'cleared' then 'open'
          when found_alert.status = 'resolved' and found_alert.facts_hash <> want.facts_hash then 'open'
          else found_alert.status end;
        update public.alerts set trigger_key = want.trigger_key, trigger_transaction_id = want.trigger_transaction_id,
          starts_at = want.starts_at, ends_at = want.ends_at, measured_value = want.measured_value,
          threshold_value = want.threshold_value, facts_hash = want.facts_hash, status = next_status,
          status_by = case when next_status = found_alert.status then status_by end,
          status_at = case when next_status = found_alert.status then status_at else now() end,
          resolution_note = case when next_status = 'resolved' then resolution_note end
        where id = found_alert.id;
      end if;

      delete from public.alert_transactions l
      where l.alert_id = found_alert.id and not l.transaction_id = any (want.transaction_ids);
      insert into public.alert_transactions (alert_id, transaction_id, company_id)
      select found_alert.id, x, p_company_id from unnest(want.transaction_ids) x
      on conflict do nothing;
      used := used || found_alert.id;
      done := done || (want.rule || ':' || want.trigger_key);
    end loop;
  end loop;

  update public.alerts set status = 'cleared', status_by = null, status_at = now()
  where company_id = p_company_id and status <> 'cleared' and not id = any (used);
end $$;

-- When alerts are rebuilt ------------------------------------------------------

-- The function from the previous migration keeps its work. This wraps it.
alter function public.import_emails(text, public.file_format, text, jsonb) set schema private;
alter function private.import_emails(text, public.file_format, text, jsonb) rename to store_emails;

create function public.import_emails(p_file_name text, p_format public.file_format, p_file_sha256 text, p_emails jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch uuid;
begin
  perform private.require_staff();
  batch := private.store_emails(p_file_name, p_format, p_file_sha256, p_emails);
  perform private.rebuild_alerts(c.company_id)
  from (select distinct a.company_id from public.extraction_outcomes o
    join public.accounts a on a.id = o.account_id where o.batch_id = batch) c;
  return batch;
end $$;

create function private.rebuild_after_threshold_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.rebuild_alerts(new.id);
  return null;
end $$;
create trigger rebuild_after_threshold_change
  after update of liquidity_floor, large_transfer_limit, net_outflow_days, concentration_limit_pct on public.companies
  for each row execute function private.rebuild_after_threshold_change();

-- Working on an alert ----------------------------------------------------------

create function public.set_alert_status(p_alert_id uuid, p_status public.alert_status, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_status public.alert_status;
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform private.require_staff();
  select status into current_status from public.alerts where id = p_alert_id for update;
  if current_status is null then
    raise exception 'Alert not found';
  elsif current_status = 'cleared' then
    raise exception 'This alert no longer applies, so its status cannot change';
  elsif p_status is null or p_status = 'cleared' then
    raise exception 'Choose open, acknowledged or resolved';
  elsif p_status = current_status then
    raise exception 'This alert is already %', p_status;
  elsif p_status = 'acknowledged' and current_status <> 'open' then
    raise exception 'Only an open alert can be acknowledged';
  elsif p_status = 'resolved' and note is null then
    raise exception 'Write a note explaining how this was resolved';
  end if;
  update public.alerts set status = p_status, status_by = auth.uid(), status_at = now(),
    resolution_note = case when p_status = 'resolved' then note end
  where id = p_alert_id;
  -- Also kept as an ordinary note, so it stays visible if the alert reopens.
  if note is not null then
    insert into public.alert_notes (alert_id, body) values (p_alert_id, note);
  end if;
end $$;

create view public.alert_overview with (security_invoker = true) as
select a.id, a.company_id, a.account_id, a.rule, a.trigger_transaction_id, a.email_id, a.starts_at, a.ends_at,
  a.measured_value, a.threshold_value, a.status, a.status_by, a.status_at, a.resolution_note, a.created_at,
  t.reference as trigger_reference, t.counterparty,
  (select count(*) from public.alert_transactions l where l.alert_id = a.id)::int as transactions,
  (select count(*) from public.alert_notes n where n.alert_id = a.id)::int as notes
from public.alerts a
left join public.transactions t on t.id = a.trigger_transaction_id;

revoke all on function private.store_emails(text, public.file_format, text, jsonb), private.expected_alerts(uuid),
  private.rebuild_alerts(uuid), private.rebuild_after_threshold_change(),
  public.import_emails(text, public.file_format, text, jsonb),
  public.set_alert_status(uuid, public.alert_status, text) from public, anon, authenticated;
grant execute on function public.import_emails(text, public.file_format, text, jsonb),
  public.set_alert_status(uuid, public.alert_status, text) to authenticated;
revoke all on public.account_ledger, public.account_positions, public.daily_cash_flow, public.alert_overview
  from public, anon, authenticated;
grant select on public.account_ledger, public.account_positions, public.daily_cash_flow, public.alert_overview
  to authenticated, service_role;

-- Raise alerts for anything imported before this migration.
select private.rebuild_alerts(id) from public.companies;
