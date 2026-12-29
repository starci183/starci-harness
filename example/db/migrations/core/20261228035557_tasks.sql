create table public.tasks (
    id uuid primary key default gen_random_uuid(),
    owner_user_id uuid not null references auth.users (id) on delete cascade,
    title text not null,
    done boolean not null default false,
    -- The list cursor round-trips this value through a JavaScript Date.
    created_at timestamptz(3) not null default now(),
    updated_at timestamptz not null default now(),
    constraint tasks_title_check check (
        char_length(title) between 1 and 120
        and title !~ '^[[:space:]]|[[:space:]]$'
    )
);

create index tasks_owner_user_id_idx on public.tasks (owner_user_id, created_at desc, id desc);

alter table public.tasks enable row level security;
alter table public.tasks force row level security;

create trigger tasks_set_updated_at
before update on public.tasks
for each row
execute function public.set_updated_at();

-- The API connects as core_app and scopes each operation to the signed-in owner.
create policy tasks_core_app_all on public.tasks
    for all to core_app using (current_user = 'core_app') with check (current_user = 'core_app');
create policy tasks_core_readonly_select on public.tasks
    for select to core_readonly using (current_user = 'core_readonly');

revoke all on table public.tasks from public, anon, authenticated;
grant select, insert, delete on table public.tasks to core_app;
grant update (title, done) on table public.tasks to core_app;
