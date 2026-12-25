-- The fenced jobs: one row per delivery key. A claim bumps the fencing token and every
-- other write of a worker carries the token it holds, so a worker that lost its claim
-- changes nothing. Only the @@appRole@@ connection reaches it.
create table @@schema@@.jobs (
    id uuid primary key default gen_random_uuid(),
    kind varchar(200) not null,
    job_key varchar(200) not null,
    status varchar(32) not null,
    current_step varchar(200),
    fencing_token bigint not null,
    starts integer not null default 0,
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

alter table @@schema@@.jobs enable row level security;
alter table @@schema@@.jobs force row level security;

create trigger jobs_set_updated_at
before update on @@schema@@.jobs
for each row
execute function @@schema@@.set_updated_at();

create policy jobs_@@appRole@@_select
on @@schema@@.jobs for select to @@appRole@@
using (kind is not null);

create policy jobs_@@appRole@@_insert
on @@schema@@.jobs for insert to @@appRole@@
with check (kind is not null);

create policy jobs_@@appRole@@_update
on @@schema@@.jobs for update to @@appRole@@
using (kind is not null)
with check (kind is not null);

revoke all on table @@schema@@.jobs from public, anon, authenticated;
grant select, insert, update on table @@schema@@.jobs to @@appRole@@;

-- The claim and the guarded writes, called through callDbFunction of platform/database (R334). A claim inserts a new key with
-- token 1 or claims a failed or expired one again, bumping the token; a done job or a live claim returns no row. Every other
-- write matches only the token the caller holds, so a worker that lost its claim changes nothing and gets no row back.
-- A delivery of the outbox runs only while its row is open (contexts/code/be/queues/job-end.yaml): a broker that outlived a restore may still hold a job whose row was ended or is gone. The tick
-- of a scheduler has no row, and its key is no uuid. A parked job is over until somebody resumes it: a resume sets `starts` to 0 and every claim raises it, so a parked row with no start is a resumed one.
create function @@schema@@.job_row_over(p_job_key varchar)
returns boolean
language sql
stable
as $$
    select p_job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
       and not exists (
           select 1 from @@schema@@.queue as q
            where q.id = case when p_job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_job_key::uuid end and q.ended_at is null)
$$;

-- `starts` counts the claims since the job was made or last resumed, before its work runs: a worker that stops in the middle has counted.
create function @@schema@@.job_claim(p_kind varchar, p_job_key varchar, p_worker varchar, p_lease_end timestamptz, p_payload jsonb, p_now timestamptz)
returns table (id uuid, kind varchar, fencing_token bigint, starts integer, current_step varchar, payload jsonb)
language sql
as $$
    insert into @@schema@@.jobs as j (kind, job_key, status, fencing_token, starts, claimed_by, lease_expires_at, payload, created_at, updated_at)
    select p_kind, p_job_key, 'running', 1, 1, p_worker, p_lease_end, p_payload, p_now, p_now where not @@schema@@.job_row_over(p_job_key)
    on conflict (job_key) do update
       set fencing_token = j.fencing_token + 1, starts = j.starts + 1, claimed_by = p_worker, lease_expires_at = p_lease_end, status = 'running', error = null, updated_at = p_now
     where j.status = 'failed' or (j.status = 'failed_awaiting_fix' and j.starts = 0) or (j.status = 'running' and j.lease_expires_at < p_now)
    returning j.id, j.kind, j.fencing_token, j.starts, j.current_step, j.payload
$$;

-- When a delivery that got no claim may come again. A row means the job is not over: another worker holds it and may have died
-- with it, or that worker failed between the refused claim and this question. No row means the job is over.
create function @@schema@@.job_held_until(p_job_key varchar)
returns table (lease_expires_at timestamptz)
language sql
stable
as $$
    select coalesce(j.lease_expires_at, j.updated_at) from @@schema@@.jobs as j where j.job_key = p_job_key and j.status in ('running', 'failed') and not @@schema@@.job_row_over(p_job_key)
$$;

create function @@schema@@.job_heartbeat(p_id uuid, p_token bigint, p_lease_end timestamptz)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set lease_expires_at = p_lease_end
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create function @@schema@@.job_advance(p_id uuid, p_token bigint, p_step varchar, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set current_step = p_step, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create function @@schema@@.job_complete(p_id uuid, p_token bigint, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set status = 'done', lease_expires_at = null, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create function @@schema@@.job_fail(p_id uuid, p_token bigint, p_reason text, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set status = 'failed', error = p_reason, lease_expires_at = null, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

revoke all on function @@schema@@.job_row_over(varchar) from public;
grant execute on function @@schema@@.job_row_over(varchar) to @@appRole@@;
revoke all on function @@schema@@.job_claim(varchar, varchar, varchar, timestamptz, jsonb, timestamptz) from public;
grant execute on function @@schema@@.job_claim(varchar, varchar, varchar, timestamptz, jsonb, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_held_until(varchar) from public;
grant execute on function @@schema@@.job_held_until(varchar) to @@appRole@@;
revoke all on function @@schema@@.job_heartbeat(uuid, bigint, timestamptz) from public;
grant execute on function @@schema@@.job_heartbeat(uuid, bigint, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_advance(uuid, bigint, varchar, timestamptz) from public;
grant execute on function @@schema@@.job_advance(uuid, bigint, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_complete(uuid, bigint, timestamptz) from public;
grant execute on function @@schema@@.job_complete(uuid, bigint, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_fail(uuid, bigint, text, timestamptz) from public;
grant execute on function @@schema@@.job_fail(uuid, bigint, text, timestamptz) to @@appRole@@;

-- Park, resume and list (contexts/code/be/jobs/hand-back.yaml). A failure a retry cannot fix parks the job as failed_awaiting_fix under the build that
-- ran it; job_park answers whether its one alert is still due. job_resume marks the parked jobs it selects (one by id, those of an
-- earlier build, or every one for the sweep, which keeps the alert raised) and answers each with its next resume number, so the
-- caller hands it back under `<job_key>.r<n>`, and opens its outbox row again in the same statement: a hand-back that never reached the broker is handed over by the relay.
create function @@schema@@.job_park(p_id uuid, p_token bigint, p_class varchar, p_reason text, p_build varchar, p_now timestamptz)
returns table (alert_due boolean)
language sql
as $$
    with before as (select j.alerted_at from @@schema@@.jobs as j where j.id = p_id),
    parked as (
        update @@schema@@.jobs as j
           set status = 'failed_awaiting_fix', failure_class = p_class, error = p_reason, parked_build = p_build, parked_at = p_now,
               alerted_at = coalesce(j.alerted_at, p_now), lease_expires_at = null, updated_at = p_now
         where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
        returning j.id
    )
    select (select b.alerted_at from before as b) is null from parked
$$;

create function @@schema@@.job_resume(p_id uuid, p_build varchar, p_sweep boolean, p_now timestamptz)
returns table (id uuid, kind varchar, job_key varchar, payload jsonb, resume_count integer)
language sql
as $$
    with resumed as (
        update @@schema@@.jobs as j
           set resume_count = j.resume_count + 1, starts = 0, alerted_at = case when p_sweep then j.alerted_at end, updated_at = p_now
         where j.status = 'failed_awaiting_fix'
           and (p_sweep or j.id = p_id or (p_build is not null and j.parked_build is distinct from p_build))
        returning j.id, j.kind, j.job_key, j.payload, j.resume_count
    ), reopened as (
        update @@schema@@.queue as q set ended_at = null, resume_count = r.resume_count, sent_at = p_now
          from resumed as r
         where q.id = case when r.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then r.job_key::uuid end
    )
    select r.id, r.kind, r.job_key, r.payload, r.resume_count from resumed as r
$$;

create function @@schema@@.job_awaiting_fix()
returns table (id uuid, kind varchar, failure_class varchar, error text, parked_at timestamptz, parked_build varchar, resume_count integer)
language sql
stable
as $$
    select j.id, j.kind, j.failure_class, coalesce(j.error, ''), j.parked_at, coalesce(j.parked_build, ''), j.resume_count
      from @@schema@@.jobs as j
     where j.status = 'failed_awaiting_fix'
     order by j.parked_at, j.id
$$;

revoke all on function @@schema@@.job_park(uuid, bigint, varchar, text, varchar, timestamptz) from public;
grant execute on function @@schema@@.job_park(uuid, bigint, varchar, text, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_resume(uuid, varchar, boolean, timestamptz) from public;
grant execute on function @@schema@@.job_resume(uuid, varchar, boolean, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_awaiting_fix() from public;
grant execute on function @@schema@@.job_awaiting_fix() to @@appRole@@;

create policy jobs_@@appRole@@_delete on @@schema@@.jobs for delete to @@appRole@@ using (status = 'done');
create policy queue_@@appRole@@_delete on @@schema@@.queue for delete to @@appRole@@ using (ended_at is not null);
grant delete on table @@schema@@.jobs, @@schema@@.queue to @@appRole@@;

-- Kind is the BullMQ queue name. A failed delivery can still be retried or resumed.
create function @@schema@@.job_prune_by_kind(p_now timestamptz, p_batch integer, p_policy jsonb)
returns table (queue_rows bigint, job_rows bigint, effect_rows bigint)
language sql
as $$
    with candidates as (
        select j.id, j.job_key, j.kind
          from @@schema@@.jobs as j
         where j.status = 'done'
           and j.updated_at < p_now - make_interval(days => coalesce(
               (p_policy -> 'days' ->> j.kind)::integer, (p_policy ->> 'defaultDays')::integer))
           and coalesce((p_policy -> 'days' ->> j.kind)::integer, (p_policy ->> 'defaultDays')::integer) >= 1
           and not exists (
               select 1 from @@schema@@.queue as q
                where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end
                  and (q.ended_at is null or q.queue <> j.kind)
           )
         order by j.updated_at, j.id
         limit least(2000, greatest(0, p_batch))
         for update of j skip locked
    ), removed_queue as (
        delete from @@schema@@.queue as q using candidates as c
         where q.id = case when c.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.job_key::uuid end and q.queue = c.kind and q.ended_at is not null
         returning q.id
    ), removed_jobs as (
        delete from @@schema@@.jobs as j using candidates as c
         where j.id = c.id and j.status = 'done'
         returning j.id
    )
    select (select count(*) from removed_queue), (select count(*) from removed_jobs),
           0::bigint;
$$;

revoke all on function @@schema@@.job_prune_by_kind(timestamptz, integer, jsonb) from public, anon, authenticated;
grant execute on function @@schema@@.job_prune_by_kind(timestamptz, integer, jsonb) to @@appRole@@;
