create table @@schema@@.@@table@@ (
    id uuid primary key default gen_random_uuid(),
    provider text not null check (provider = '@@provider@@'),
    delivery_id text not null,
    received_at timestamptz not null default now(),
    payload jsonb not null,
    processed_at timestamptz,
    constraint @@table@@_provider_delivery_id_key unique (provider, delivery_id)
);

alter table @@schema@@.@@table@@ enable row level security;
alter table @@schema@@.@@table@@ force row level security;

-- The dedicated @@appRole@@ PostgreSQL role is the only application path. With no anon or authenticated policy,
-- RLS denies those PostgREST roles by default; the service-role JWT is deliberately not granted here.
create policy "@@table@@_@@appRole@@_select"
on @@schema@@.@@table@@ for select to @@appRole@@
using (provider = '@@provider@@');

create policy "@@table@@_@@appRole@@_insert"
on @@schema@@.@@table@@ for insert to @@appRole@@
with check (provider = '@@provider@@');

create policy "@@table@@_@@appRole@@_update"
on @@schema@@.@@table@@ for update to @@appRole@@
using (provider = '@@provider@@')
with check (provider = '@@provider@@');

revoke all on table @@schema@@.@@table@@ from public, anon, authenticated;
grant select, insert, update on table @@schema@@.@@table@@ to @@appRole@@;
