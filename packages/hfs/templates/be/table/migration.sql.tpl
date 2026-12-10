create table {{schema}}.{{tableSql}} (
    id uuid primary key default gen_random_uuid(),
    owner_user_id uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index {{table}}_owner_user_id_idx on {{schema}}.{{tableSql}} (owner_user_id);

alter table {{schema}}.{{tableSql}} enable row level security;
alter table {{schema}}.{{tableSql}} force row level security;

create trigger {{table}}_set_updated_at
before update on {{schema}}.{{tableSql}}
for each row
execute function private.set_updated_at();

create policy "{{table}}_app_be_select"
on {{schema}}.{{tableSql}}
for select
to app_be
using (owner_user_id is not null);

create policy "{{table}}_app_be_insert"
on {{schema}}.{{tableSql}}
for insert
to app_be
with check (owner_user_id is not null);

create policy "{{table}}_app_be_update"
on {{schema}}.{{tableSql}}
for update
to app_be
using (owner_user_id is not null)
with check (owner_user_id is not null);

create policy "{{table}}_app_be_delete"
on {{schema}}.{{tableSql}}
for delete
to app_be
using (owner_user_id is not null);

revoke all on table {{schema}}.{{tableSql}} from public, anon, authenticated;
grant select, insert, update, delete on table {{schema}}.{{tableSql}} to app_be;
