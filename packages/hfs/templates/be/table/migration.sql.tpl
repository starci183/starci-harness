-- {{schema}}.set_updated_at() is this module's own helper, written once by the baseline migration of its database; never another module's.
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
execute function {{schema}}.set_updated_at();

create policy "{{table}}_{{appRole}}_select"
on {{schema}}.{{tableSql}}
for select
to {{appRole}}
using (owner_user_id is not null);

create policy "{{table}}_{{appRole}}_insert"
on {{schema}}.{{tableSql}}
for insert
to {{appRole}}
with check (owner_user_id is not null);

create policy "{{table}}_{{appRole}}_update"
on {{schema}}.{{tableSql}}
for update
to {{appRole}}
using (owner_user_id is not null)
with check (owner_user_id is not null);

create policy "{{table}}_{{appRole}}_delete"
on {{schema}}.{{tableSql}}
for delete
to {{appRole}}
using (owner_user_id is not null);

revoke all on table {{schema}}.{{tableSql}} from public, anon, authenticated;
grant select, insert, update, delete on table {{schema}}.{{tableSql}} to {{appRole}};
