-- Marks this database as a demo and loads Ark's company registry from fixtures/README.txt.
-- It adds no emails or transactions. Run once on an empty database, after `npm run seed:users`.
-- Never run it on a real database: the marker allows the demo reset.
insert into private.demo_environment default values;

insert into public.companies (name, liquidity_floor, large_transfer_limit) values
  ('Alpha Commodities', 2000000, 5000000),
  ('Horizon Trading', 5000000, 10000000);

insert into public.accounts (company_id, bank, suffix, opening_balance, opening_on)
select c.id, x.bank, x.suffix, x.opening_balance, date '2026-12-21'
from (values
  ('Alpha Commodities', 'Bank A', '1234', 8000000),
  ('Horizon Trading', 'Bank B', '5678', 15000000)
) as x(company, bank, suffix, opening_balance)
join public.companies c on c.name = x.company;

do $$
declare
  added int;
begin
  insert into public.profiles (id, role, full_name)
  select u.id, x.role::public.user_role, x.full_name
  from (values
    ('admin@monitoring.example', 'admin', 'Demo Administrator'),
    ('officer@monitoring.example', 'officer', 'Demo Officer'),
    ('viewer.alpha@monitoring.example', 'viewer', 'Alpha Viewer'),
    ('viewer.horizon@monitoring.example', 'viewer', 'Horizon Viewer')
  ) as x(email, role, full_name)
  join auth.users u on u.email = x.email;
  get diagnostics added = row_count;
  if added <> 4 then
    raise exception 'Create the demo users first (npm run seed:users)';
  end if;
end $$;

insert into public.company_access (user_id, company_id)
select u.id, c.id
from (values
  ('viewer.alpha@monitoring.example', 'Alpha Commodities'),
  ('viewer.horizon@monitoring.example', 'Horizon Trading')
) as x(email, company)
join auth.users u on u.email = x.email
join public.companies c on c.name = x.company;
