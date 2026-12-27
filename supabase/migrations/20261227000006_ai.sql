-- What the AI pages need: the facts for a report, totals for a filtered register, and a daily limit.

-- Everything the model may see about one company. It runs as the reader, so RLS applies. Descriptions
-- are left out on purpose: they are free text from emails and could hold instructions.
create function public.company_facts(p_company_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with current_alerts as (
    select a.*, (select array_agg(t.reference order by t.occurred_at, t.reference collate "C")
      from (select t.reference, t.occurred_at from public.alert_transactions l join public.transactions t on t.id = l.transaction_id
        where l.alert_id = a.id order by t.occurred_at, t.reference collate "C" limit 10) t) as reference_list
    from public.alert_overview a where a.company_id = p_company_id and a.status <> 'cleared'
    order by a.starts_at desc, a.rule, a.id limit 60
  ),
  chosen as (
    select r.* from public.transaction_register r
    where r.company_id = p_company_id and (
      r.id in (select l.transaction_id from public.alert_transactions l join current_alerts a on a.id = l.alert_id)
      or r.id in (select t.id from public.transactions t where t.company_id = p_company_id order by t.amount desc, t.id limit 10))
    order by r.amount desc, r.id limit 80
  ),
  outflow as (select nullif(sum(amount), 0) as total from public.transactions where company_id = p_company_id and type = 'debit'),
  inflow as (select nullif(sum(amount), 0) as total from public.transactions where company_id = p_company_id and type = 'credit'),
  parties as (
    select min(counterparty) as name, type, sum(amount) as total, count(*)::int as payments,
      round(sum(amount) * 100 / case type when 'debit' then (select total from outflow) else (select total from inflow) end, 2) as share,
      row_number() over (partition by type order by sum(amount) desc, lower(counterparty)) as place
    from public.transactions where company_id = p_company_id and counterparty is not null group by lower(counterparty), type
  ),
  groups as (
    select category, type, sum(amount) as total, count(*)::int as payments,
      round(sum(amount) * 100 / case type when 'debit' then (select total from outflow) else (select total from inflow) end, 2) as share
    from public.transactions where company_id = p_company_id group by category, type
  ),
  days as (select * from public.daily_totals where company_id = p_company_id order by day desc limit 60)
  select jsonb_build_object(
    'company', c.name,
    'limits', jsonb_build_object('liquidity_floor', c.liquidity_floor::text, 'large_transfer_limit', c.large_transfer_limit::text),
    'totals', (select jsonb_build_object('transactions', p.transactions, 'credits', p.credits, 'debits', p.debits, 'inflow', p.inflow::text,
        'outflow', p.outflow::text, 'net', p.net::text, 'estimated_balance', p.estimated_balance::text, 'reported_balances', p.reported_balances,
        'balance_mismatches', p.balance_mismatches, 'postings_below_floor', p.postings_below_floor,
        'low_periods', (select count(*) from public.alerts a where a.company_id = c.id and a.rule = 'low_liquidity' and a.status <> 'cleared'),
        'days', (select count(*) from public.daily_totals d where d.company_id = c.id),
        'outflow_days', (select count(*) from public.daily_totals d where d.company_id = c.id and d.net < 0),
        'first_day', (select min(d.day) from public.daily_totals d where d.company_id = c.id),
        'last_day', (select max(d.day) from public.daily_totals d where d.company_id = c.id))
      from public.position_totals p where p.company_id = c.id),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('bank', a.bank, 'suffix', a.suffix, 'opening_balance', a.opening_balance::text,
        'estimated_balance', a.estimated_balance::text, 'below_floor', a.below_floor, 'reported_balance', a.reported_balance::text,
        'reported_at', a.reported_at, 'lowest_balance', a.lowest_balance::text, 'lowest_reference', a.lowest_reference) order by a.bank, a.suffix), '[]')
      from public.account_overview a where a.company_id = c.id),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'inflow', d.inflow::text, 'outflow', d.outflow::text, 'net', d.net::text,
        'transactions', d.transactions) order by d.day), '[]') from days d),
    'alerts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'rule', a.rule, 'measured_value', a.measured_value::text,
        'threshold_value', a.threshold_value::text, 'counterparty', a.counterparty, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
        'transactions', a.transactions, 'references', to_jsonb(coalesce(a.reference_list, '{}'))) order by a.starts_at, a.rule, a.id), '[]') from current_alerts a),
    'counterparties', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'type', p.type, 'total', p.total::text, 'share', p.share::text,
        'payments', p.payments) order by p.type, p.place), '[]') from parties p where p.place <= 5),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('category', g.category, 'type', g.type, 'total', g.total::text, 'share', g.share::text,
        'payments', g.payments) order by g.type, g.total desc, g.category), '[]') from groups g),
    'transactions', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'reference', t.reference, 'type', t.type, 'amount', t.amount::text,
        'occurred_at', t.occurred_at, 'category', t.category, 'counterparty', t.counterparty, 'estimated_balance', t.estimated_balance::text)
        order by t.occurred_at, t.reference collate "C", t.id), '[]') from chosen t))
  from public.companies c where c.id = p_company_id
$$;

-- Count and totals for the register's filters. A null filter is not applied.
create function public.register_totals(p_search text default null, p_company uuid default null, p_account uuid default null,
  p_type public.transaction_type default null, p_category text default null, p_from date default null, p_to date default null,
  p_min numeric default null, p_max numeric default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('transactions', count(*), 'inflow', coalesce(sum(amount) filter (where type = 'credit'), 0.00)::text,
    'outflow', coalesce(sum(amount) filter (where type = 'debit'), 0.00)::text)
  from public.transaction_register
  where (p_search is null or search_text ilike p_search) and (p_company is null or company_id = p_company)
    and (p_account is null or account_id = p_account) and (p_type is null or type = p_type)
    and (p_category is null or category = p_category) and (p_from is null or day >= p_from) and (p_to is null or day <= p_to)
    and (p_min is null or amount >= p_min) and (p_max is null or amount <= p_max)
$$;

-- Records one AI request, or refuses it. The limits are for everyone together, because the demo
-- accounts are shared and each request costs money.
create function public.start_ai_request(p_kind public.ai_request_kind) returns void
language plpgsql security definer set search_path = '' as $$
declare
  daily_limit int := case p_kind when 'report' then 20 else 60 end;
begin
  if p_kind = 'report' then
    perform private.require_staff();
  elsif private.current_role() is null then
    raise exception 'You do not have access';
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_requests'));
  if (select count(*) from public.ai_requests where kind = p_kind and created_at > now() - interval '24 hours') >= daily_limit then
    raise exception 'The limit of % AI % in 24 hours has been reached. Everything else still works.',
      daily_limit, case p_kind when 'report' then 'reports' else 'questions' end;
  end if;
  insert into public.ai_requests (user_id, kind) values (auth.uid(), p_kind);
end $$;

revoke all on function public.company_facts(uuid),
  public.register_totals(text, uuid, uuid, public.transaction_type, text, date, date, numeric, numeric),
  public.start_ai_request(public.ai_request_kind) from public, anon, authenticated;
grant execute on function public.company_facts(uuid),
  public.register_totals(text, uuid, uuid, public.transaction_type, text, date, date, numeric, numeric),
  public.start_ai_request(public.ai_request_kind) to authenticated;
