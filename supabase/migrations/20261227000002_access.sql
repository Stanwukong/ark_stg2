-- Row-level security and grants. The helpers are security definer so that policies can read
-- profiles and company access without depending on those tables' own policies.

create function private.current_role() returns public.user_role
language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = (select auth.uid()) $$;

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(private.current_role() in ('admin', 'officer'), false) $$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select coalesce(private.current_role() = 'admin', false) $$;

-- The single definition of which companies the signed-in user can read.
create function private.readable_companies() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.companies where private.is_staff()
  union
  select a.company_id from public.company_access a
  where a.user_id = (select auth.uid()) and private.current_role() = 'viewer'
$$;

-- Start from nothing. Supabase's default privileges are broader than this app needs.
do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

revoke all on all tables in schema public, private from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public, private from public, anon, authenticated;
revoke all on schema private from public, anon;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant usage on schema public, private to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function private.current_role(), private.is_staff(), private.is_admin(),
  private.readable_companies() to authenticated, service_role;

-- Read -----------------------------------------------------------------------

grant select on all tables in schema public to authenticated;

create policy read on public.companies for select to authenticated
  using (id in (select private.readable_companies()));
create policy read on public.accounts for select to authenticated
  using (company_id in (select private.readable_companies()));
create policy read on public.transactions for select to authenticated
  using (company_id in (select private.readable_companies()));
create policy read on public.alerts for select to authenticated
  using (company_id in (select private.readable_companies()));
create policy read on public.alert_transactions for select to authenticated
  using (company_id in (select private.readable_companies()));
create policy read on public.ai_reports for select to authenticated
  using (company_id in (select private.readable_companies()));

-- Each subquery runs under the other table's own policy, so the two cannot drift apart.
create policy read on public.alert_notes for select to authenticated
  using (exists (select 1 from public.alerts a where a.id = alert_id));
create policy read on public.transaction_emails for select to authenticated
  using (exists (select 1 from public.transactions t where t.id = transaction_id));

-- A viewer sees an email only as the proof of a transaction or alert they can already see.
-- Unmatched emails belong to no company, so only staff see them.
create policy read on public.raw_emails for select to authenticated
  using ((select private.is_staff())
    or exists (select 1 from public.transaction_emails te where te.email_id = raw_emails.id)
    or exists (select 1 from public.alerts a where a.email_id = raw_emails.id));
create policy read on public.extraction_outcomes for select to authenticated
  using ((select private.is_staff())
    or exists (select 1 from public.raw_emails e where e.id = extraction_outcomes.email_id));

create policy read on public.import_batches for select to authenticated using ((select private.is_staff()));
create policy read on public.email_reviews for select to authenticated using ((select private.is_staff()));

create policy read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_staff()));
create policy read on public.company_access for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy read on public.ai_requests for select to authenticated using ((select private.is_admin()));
create policy read on public.audit_log for select to authenticated using ((select private.is_admin()));

-- Write ----------------------------------------------------------------------
-- Everything else is written by database functions or trusted server jobs.

grant update (liquidity_floor, large_transfer_limit) on public.companies to authenticated;
create policy admin_update on public.companies for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

grant insert (alert_id, body) on public.alert_notes to authenticated;
create policy staff_insert on public.alert_notes for insert to authenticated
  with check ((select private.is_staff()) and author_id = (select auth.uid()));
