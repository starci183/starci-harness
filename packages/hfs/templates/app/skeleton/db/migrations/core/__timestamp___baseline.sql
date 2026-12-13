-- The roles of this database (core_owner, core_migrator, core_app, core_readonly) are created by the roles bootstrap (the superuser, before the
-- first migration), never by a migration: this file runs as the migrator under SET ROLE core_owner.

-- The helper of this module (the database `core`, schema public): one per module, never another module's.
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

-- The device sessions and rotating refresh tokens of @starci/auth. A token is stored by its sha256 only; a rotated token stays,
-- marked used, so a replay is detected: a replay inside the grace window gets a successor of its own (raced_count bounds how many),
-- an older one ends the session and every token of it.
-- identity_attempts counts the sign-in attempts of one address in a window every replica shares (the budget of failures).
-- The app owns auth.users (db/bootstrap.sql) and the role core_app.

create table public.identity_sessions (
    id uuid primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now(),
    refreshed_at timestamptz not null default now(),
    user_agent text,
    ip text
);

create index identity_sessions_user_idx on public.identity_sessions (user_id);

create table public.identity_refresh_tokens (
    id uuid primary key default gen_random_uuid(),
    identity_session_id uuid not null references public.identity_sessions (id) on delete cascade,
    user_id uuid not null,
    token_hash text not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null,
    used_at timestamptz,
    raced_count integer not null default 0,
    constraint identity_refresh_tokens_hash_key unique (token_hash)
);

create index identity_refresh_tokens_session_idx on public.identity_refresh_tokens (identity_session_id);
create index identity_refresh_tokens_expiry_idx on public.identity_refresh_tokens (user_id, expires_at);

create table public.identity_attempts (
    id uuid primary key default gen_random_uuid(),
    key varchar(128) not null,
    hits integer not null,
    reset_at timestamptz not null,
    constraint identity_attempts_key_key unique (key)
);

create index identity_attempts_reset_idx on public.identity_attempts (reset_at);

alter table public.identity_sessions enable row level security;
alter table public.identity_sessions force row level security;
alter table public.identity_refresh_tokens enable row level security;
alter table public.identity_refresh_tokens force row level security;
alter table public.identity_attempts enable row level security;
alter table public.identity_attempts force row level security;

revoke all on table public.identity_sessions from public;
revoke all on table public.identity_refresh_tokens from public;
revoke all on table public.identity_attempts from public;
grant select, insert, update, delete on table public.identity_sessions to core_app;
grant select, insert, update, delete on table public.identity_refresh_tokens to core_app;
grant select, insert, update, delete on table public.identity_attempts to core_app;

create policy identity_sessions_core_app_all on public.identity_sessions
    for all to core_app using (current_user = 'core_app') with check (current_user = 'core_app');
create policy identity_refresh_tokens_core_app_all on public.identity_refresh_tokens
    for all to core_app using (current_user = 'core_app') with check (current_user = 'core_app');
create policy identity_attempts_core_app_all on public.identity_attempts
    for all to core_app using (current_user = 'core_app') with check (current_user = 'core_app');

{{> app/auth-doors.sql.partial}}

{{> app/auth-provider-doors.sql.partial}}

-- The single-use links that confirm a mailbox or reset a password (the email doors of sign-in): only the sha256 of the token is
-- stored, a spent link stays marked used, and a new link of the same purpose ends the older ones.
create table public.identity_email_tokens (
    id uuid primary key,
    user_id uuid not null references auth.users (id) on delete cascade,
    purpose varchar(16) not null check (purpose in ('confirm', 'reset')),
    token_hash varchar(64) not null,
    expires_at timestamptz not null,
    used_at timestamptz,
    created_at timestamptz not null,
    constraint identity_email_tokens_hash_key unique (token_hash)
);

create index identity_email_tokens_user_idx on public.identity_email_tokens (user_id, purpose);

alter table public.identity_email_tokens enable row level security;
alter table public.identity_email_tokens force row level security;
revoke all on table public.identity_email_tokens from public;
grant select, insert, update, delete on table public.identity_email_tokens to core_app;
create policy identity_email_tokens_core_app_all on public.identity_email_tokens
    for all to core_app using (current_user = 'core_app') with check (current_user = 'core_app');

create table public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    display_name text not null check (char_length(display_name) between 1 and 120),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

create trigger profiles_set_updated_at
before update on public.profiles
for each row
execute function public.set_updated_at();

create policy profiles_core_app_select
on public.profiles
for select
to core_app
using (current_user = 'core_app');

create policy profiles_core_app_insert
on public.profiles
for insert
to core_app
with check (current_user = 'core_app');

create policy profiles_core_app_update
on public.profiles
for update
to core_app
using (current_user = 'core_app')
with check (current_user = 'core_app');

grant usage on schema public to core_app;
revoke all on table public.profiles from public, anon, authenticated;
grant select, insert on table public.profiles to core_app;
grant update (display_name) on table public.profiles to core_app;

-- The rate limit windows of platform/http-security: every api replica counts a caller's hits in the same row, and a hit
-- that opens a fresh window prunes a bounded batch of the ended ones.
create table public.http_security_rate_windows (
    id uuid primary key default gen_random_uuid(),
    key varchar(128) not null,
    hits integer not null check (hits > 0),
    reset_at timestamptz not null,
    constraint http_security_rate_windows_key_key unique (key)
);

create index http_security_rate_windows_reset_at_idx on public.http_security_rate_windows (reset_at);

alter table public.http_security_rate_windows enable row level security;
alter table public.http_security_rate_windows force row level security;

create policy http_security_rate_windows_core_app_select
on public.http_security_rate_windows
for select
to core_app
using (current_user = 'core_app');

create policy http_security_rate_windows_core_app_insert
on public.http_security_rate_windows
for insert
to core_app
with check (current_user = 'core_app');

create policy http_security_rate_windows_core_app_update
on public.http_security_rate_windows
for update
to core_app
using (current_user = 'core_app')
with check (current_user = 'core_app');

create policy http_security_rate_windows_core_app_delete
on public.http_security_rate_windows
for delete
to core_app
using (current_user = 'core_app');

revoke all on table public.http_security_rate_windows from public, anon, authenticated;
grant select, insert, update, delete on table public.http_security_rate_windows to core_app;
