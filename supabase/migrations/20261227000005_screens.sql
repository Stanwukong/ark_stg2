-- Views for the pages. Totals are added up here, so no page ever adds up money.

-- One row for each company, and one with no company for everything the reader can see.
create view public.position_totals with (security_invoker = true) as
select company_id, count(*)::int as accounts, sum(transactions)::int as transactions, sum(credits)::int as credits,
  sum(debits)::int as debits, sum(inflow) as inflow, sum(outflow) as outflow, sum(net) as net,
  sum(estimated_balance) as estimated_balance, sum(reported_balances)::int as reported_balances,
  sum(balance_mismatches)::int as balance_mismatches, sum(postings_below_floor)::int as postings_below_floor
from public.account_positions
group by grouping sets ((company_id), ())
having count(*) > 0;

create view public.daily_totals with (security_invoker = true) as
select company_id, day, sum(inflow) as inflow, sum(outflow) as outflow, sum(net) as net, sum(transactions)::int as transactions
from public.daily_cash_flow
group by grouping sets ((company_id, day), (day));

create view public.account_overview with (security_invoker = true) as
select p.*, c.name as company, a.bank, a.suffix, a.opening_on, c.liquidity_floor,
  p.estimated_balance < c.liquidity_floor as below_floor,
  (select count(*) from public.alerts x where x.company_id = p.company_id and x.status = 'open')::int as company_open_alerts
from public.account_positions p
join public.accounts a on a.id = p.account_id
join public.companies c on c.id = p.company_id;

create view public.transaction_register with (security_invoker = true) as
select t.id, t.company_id, c.name as company, t.account_id, a.bank, a.suffix, t.reference, t.type, t.amount, t.occurred_at,
  l.day, t.description, t.counterparty, t.category, t.reported_balance, l.estimated_balance, l.balance_difference, l.below_floor,
  (select count(*) from public.transaction_emails e where e.transaction_id = t.id)::int as emails,
  concat_ws(' ', t.reference, t.description, t.counterparty, t.category) as search_text
from public.transactions t
join public.account_ledger l on l.transaction_id = t.id
join public.accounts a on a.id = t.account_id
join public.companies c on c.id = t.company_id;

create view public.alert_postings with (security_invoker = true) as
select l.alert_id, r.* from public.alert_transactions l join public.transaction_register r on r.id = l.transaction_id;

revoke all on public.position_totals, public.daily_totals, public.account_overview, public.transaction_register, public.alert_postings
  from public, anon, authenticated;
grant select on public.position_totals, public.daily_totals, public.account_overview, public.transaction_register, public.alert_postings
  to authenticated, service_role;
