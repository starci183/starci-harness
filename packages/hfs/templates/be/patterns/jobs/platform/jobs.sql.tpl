-- The fenced jobs: one row per delivery key. A claim bumps the fencing token and every
-- other write of a worker carries the token it holds, so a worker that lost its claim
-- changes nothing. Only the @@appRole@@ connection reaches it.
create table public.jobs (
    id uuid primary key default gen_random_uuid(),
    kind varchar(200) not null,
    job_key varchar(200) not null,
    status varchar(32) not null,
    current_step varchar(200),
    fencing_token bigint not null,
    claimed_by varchar(200),
    lease_expires_at timestamptz,
    payload jsonb not null,
    error text,
    failure_class varchar(16),
    parked_build varchar(200),
    parked_at timestamptz,
    alerted_at timestamptz,
    resume_count integer not null default 0,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    constraint jobs_job_key_key unique (job_key),
    constraint jobs_status_check check (status in ('running', 'failed', 'failed_awaiting_fix', 'done')),
    constraint jobs_failure_class_check check (failure_class in ('transient', 'input', 'code', 'config')),
    constraint jobs_fencing_token_check check (fencing_token >= 1)
);

alter table public.jobs enable row level security;
alter table public.jobs force row level security;

create trigger jobs_set_updated_at
before update on public.jobs
for each row
execute function public.set_updated_at();

create policy jobs_@@appRole@@_select
on public.jobs for select to @@appRole@@
using (kind is not null);

create policy jobs_@@appRole@@_insert
on public.jobs for insert to @@appRole@@
with check (kind is not null);

create policy jobs_@@appRole@@_update
on public.jobs for update to @@appRole@@
using (kind is not null)
with check (kind is not null);

revoke all on table public.jobs from public, anon, authenticated;
grant select, insert, update on table public.jobs to @@appRole@@;

-- The claim and the guarded writes, called through callDbFunction of platform/database (R334). A claim inserts a new key with
-- token 1 or claims a failed or expired one again, bumping the token; a done job or a live claim returns no row. Every other
-- write matches only the token the caller holds, so a worker that lost its claim changes nothing and gets no row back.
create function public.job_claim(p_kind varchar, p_job_key varchar, p_worker varchar, p_lease_end timestamptz, p_payload jsonb, p_now timestamptz)
returns table (id uuid, kind varchar, fencing_token bigint, current_step varchar, payload jsonb)
language sql
as $$
    insert into public.jobs as j (kind, job_key, status, fencing_token, claimed_by, lease_expires_at, payload, created_at, updated_at)
    values (p_kind, p_job_key, 'running', 1, p_worker, p_lease_end, p_payload, p_now, p_now)
    on conflict (job_key) do update
       set fencing_token = j.fencing_token + 1, claimed_by = p_worker, lease_expires_at = p_lease_end, status = 'running', error = null, updated_at = p_now
     where j.status in ('failed', 'failed_awaiting_fix') or (j.status = 'running' and j.lease_expires_at < p_now)
    returning j.id, j.kind, j.fencing_token, j.current_step, j.payload
$$;

create function public.job_advance(p_id uuid, p_token bigint, p_step varchar, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update public.jobs as j set current_step = p_step, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create function public.job_complete(p_id uuid, p_token bigint, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update public.jobs as j set status = 'done', lease_expires_at = null, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create function public.job_fail(p_id uuid, p_token bigint, p_reason text, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update public.jobs as j set status = 'failed', error = p_reason, lease_expires_at = null, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

revoke all on function public.job_claim(varchar, varchar, varchar, timestamptz, jsonb, timestamptz) from public;
grant execute on function public.job_claim(varchar, varchar, varchar, timestamptz, jsonb, timestamptz) to @@appRole@@;
revoke all on function public.job_advance(uuid, bigint, varchar, timestamptz) from public;
grant execute on function public.job_advance(uuid, bigint, varchar, timestamptz) to @@appRole@@;
revoke all on function public.job_complete(uuid, bigint, timestamptz) from public;
grant execute on function public.job_complete(uuid, bigint, timestamptz) to @@appRole@@;
revoke all on function public.job_fail(uuid, bigint, text, timestamptz) from public;
grant execute on function public.job_fail(uuid, bigint, text, timestamptz) to @@appRole@@;

-- Park, resume and list (BE-RESILIENCE-2). A failure a retry cannot fix parks the job as failed_awaiting_fix under the build that
-- ran it; job_park answers whether its one alert is still due. job_resume marks the parked jobs it selects (one by id, those of an
-- earlier build, or every one for the sweep, which keeps the alert raised) and answers each with its next resume number, so the
-- caller hands it back under `<job_key>:r<n>`; the claim takes a failed_awaiting_fix row again like a failed one.
create function public.job_park(p_id uuid, p_token bigint, p_class varchar, p_reason text, p_build varchar, p_now timestamptz)
returns table (alert_due boolean)
language sql
as $$
    with before as (select j.alerted_at from public.jobs as j where j.id = p_id),
    parked as (
        update public.jobs as j
           set status = 'failed_awaiting_fix', failure_class = p_class, error = p_reason, parked_build = p_build, parked_at = p_now,
               alerted_at = coalesce(j.alerted_at, p_now), lease_expires_at = null, updated_at = p_now
         where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
        returning j.id
    )
    select (select b.alerted_at from before as b) is null from parked
$$;

create function public.job_resume(p_id uuid, p_build varchar, p_sweep boolean, p_now timestamptz)
returns table (id uuid, kind varchar, job_key varchar, payload jsonb, resume_count integer)
language sql
as $$
    update public.jobs as j
       set resume_count = j.resume_count + 1, alerted_at = case when p_sweep then j.alerted_at end, updated_at = p_now
     where j.status = 'failed_awaiting_fix'
       and (p_sweep or j.id = p_id or (p_build is not null and j.parked_build is distinct from p_build))
    returning j.id, j.kind, j.job_key, j.payload, j.resume_count
$$;

create function public.job_awaiting_fix()
returns table (id uuid, kind varchar, failure_class varchar, error text, parked_at timestamptz, parked_build varchar, resume_count integer)
language sql
stable
as $$
    select j.id, j.kind, j.failure_class, coalesce(j.error, ''), j.parked_at, coalesce(j.parked_build, ''), j.resume_count
      from public.jobs as j
     where j.status = 'failed_awaiting_fix'
     order by j.parked_at, j.id
$$;

revoke all on function public.job_park(uuid, bigint, varchar, text, varchar, timestamptz) from public;
grant execute on function public.job_park(uuid, bigint, varchar, text, varchar, timestamptz) to @@appRole@@;
revoke all on function public.job_resume(uuid, varchar, boolean, timestamptz) from public;
grant execute on function public.job_resume(uuid, varchar, boolean, timestamptz) to @@appRole@@;
revoke all on function public.job_awaiting_fix() from public;
grant execute on function public.job_awaiting_fix() to @@appRole@@;

-- The scheduler ticks of platform/jobs (R335): one row per tick holds the last UTC minute it fired. Every replica's
-- @nestjs/schedule fires the tick; under advisoryXactLock('tick:<name>') job_tick_claim moves the row to the new minute and
-- answers claimed, so exactly one replica enqueues the tick's job per minute and a replica that comes later answers not claimed.
create table public.job_ticks (
    id uuid primary key default gen_random_uuid(),
    name varchar(200) not null,
    minute varchar(16) not null,
    constraint job_ticks_name_key unique (name)
);

alter table public.job_ticks enable row level security;
alter table public.job_ticks force row level security;

create policy job_ticks_@@appRole@@_select
on public.job_ticks for select to @@appRole@@
using (name is not null);

create policy job_ticks_@@appRole@@_insert
on public.job_ticks for insert to @@appRole@@
with check (name is not null);

create policy job_ticks_@@appRole@@_update
on public.job_ticks for update to @@appRole@@
using (name is not null)
with check (name is not null);

revoke all on table public.job_ticks from public, anon, authenticated;
grant select, insert, update on table public.job_ticks to @@appRole@@;

create function public.job_tick_claim(p_name varchar, p_minute varchar)
returns table (claimed boolean)
language sql
as $$
    with moved as (
        insert into public.job_ticks as t (name, minute) values (p_name, p_minute)
        on conflict (name) do update set minute = excluded.minute
         where t.minute < excluded.minute
        returning true as claimed
    )
    select coalesce((select m.claimed from moved as m), false)
$$;

revoke all on function public.job_tick_claim(varchar, varchar) from public;
grant execute on function public.job_tick_claim(varchar, varchar) to @@appRole@@;

create policy jobs_@@appRole@@_delete on public.jobs for delete to @@appRole@@ using (status = 'done');
create policy queue_@@appRole@@_delete on public.queue for delete to @@appRole@@ using (sent_at is not null);
grant delete on table public.jobs, public.queue to @@appRole@@;

-- Kind is the BullMQ queue name. A failed delivery can still be retried or resumed.
create function public.job_prune_by_kind(p_now timestamptz, p_batch integer, p_policy jsonb)
returns table (queue_rows bigint, job_rows bigint, effect_rows bigint)
language sql
as $$
    with candidates as (
        select j.id, j.job_key, j.kind
          from public.jobs as j
         where j.status = 'done'
           and j.updated_at < p_now - make_interval(days => coalesce(
               (p_policy -> 'days' ->> j.kind)::integer, (p_policy ->> 'defaultDays')::integer))
           and coalesce((p_policy -> 'days' ->> j.kind)::integer, (p_policy ->> 'defaultDays')::integer) >= 1
           and not exists (
               select 1 from public.queue as q where q.id::text = j.job_key
                and (q.sent_at is null or q.queue <> j.kind)
           )
         order by j.updated_at, j.id
         limit least(2000, greatest(0, p_batch))
         for update of j skip locked
    ), removed_queue as (
        delete from public.queue as q using candidates as c
         where q.id::text = c.job_key and q.queue = c.kind and q.sent_at is not null
         returning q.id
    ), removed_jobs as (
        delete from public.jobs as j using candidates as c
         where j.id = c.id and j.status = 'done'
         returning j.id
    )
    select (select count(*) from removed_queue), (select count(*) from removed_jobs),
           0::bigint;
$$;

revoke all on function public.job_prune_by_kind(timestamptz, integer, jsonb) from public, anon, authenticated;
grant execute on function public.job_prune_by_kind(timestamptz, integer, jsonb) to @@appRole@@;
