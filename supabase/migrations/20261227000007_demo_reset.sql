-- Returns a demo to its state before any import. Only the server can call it, and only a database
-- marked as a demo accepts it. Each table is named, so a new one that is missed causes an error.
create function public.reset_demo(p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.demo_environment) then
    raise exception 'This is not a demo, so its data cannot be reset';
  end if;
  if not exists (select 1 from public.profiles where id = p_actor and role in ('admin', 'officer')) then
    raise exception 'Only staff can reset the demo';
  end if;
  perform pg_advisory_xact_lock(hashtext('import_emails')); -- waits for a running import

  truncate public.import_batches, public.raw_emails, public.extraction_outcomes, public.transactions, public.transaction_emails,
    public.email_reviews, public.alerts, public.alert_transactions, public.alert_notes, public.ai_reports;
  update public.companies c set liquidity_floor = x.floor, large_transfer_limit = x.large, net_outflow_days = default, concentration_limit_pct = default
  from (values ('Alpha Commodities', 2000000, 5000000), ('Horizon Trading', 5000000, 10000000)) as x(name, floor, large)
  where c.name = x.name;

  -- ai_requests stays, or a reset would also reset the daily limit. The audit log restarts with this entry.
  truncate public.audit_log;
  insert into public.audit_log (actor_id, action, table_name, record_id) values (p_actor, 'reset', 'demo', 'all');
end $$;

revoke all on function public.reset_demo(uuid) from public, anon, authenticated;
grant execute on function public.reset_demo(uuid) to service_role;
