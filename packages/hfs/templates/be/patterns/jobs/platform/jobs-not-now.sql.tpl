-- @starci/jobs, schema version 3: a job whose work finds that what it needs is full waits and keeps its try, and a job that stands says since when. A copy belongs in the migrations of the database that holds the jobs, after version 2, with the same two placeholders filled in.
-- No table, column or function of the versions before goes away, so a process that still runs the package before it goes on beside the new one. The three functions that tell where a job stands answer three columns more, the list of standing jobs one:
-- Postgres makes a function with another answer only after a drop, which takes its rights with it, so this file grants them again.

-- == part 1: tables ==
-- `put_back_since`: since when the job is put back at every start, without one between that began to work. `put_back_token`: the token of the start that was put back last. Together they say whether the job is put back now
-- (its token is still that one) and whether the next one goes on from it, so no other function has to clear them. The reason stands in `error`.
-- `parked_since`: since when the job stands. `parked_at` is the last time it was set aside, which every try of the sweep moves; this is the first of the stretch, until the job is done or a person hands it back.
alter table @@schema@@.jobs
    add column if not exists put_back_since timestamptz,
    add column if not exists put_back_token bigint,
    add column if not exists parked_since timestamptz;

create index if not exists jobs_put_back_idx on @@schema@@.jobs (kind) where status = 'failed' and put_back_token is not null;

-- == part 2: functions ==

-- Puts a job back that found no place before it did anything. One statement ends the start and gives its try back, under the token of the claim as every other write: a worker that lost the job gives nothing back.
-- `token_at_resume` goes on with the token, for a start that is put back is none of those after which a stop gives no start back (see job_let_go).
create or replace function @@schema@@.job_put_back(p_id uuid, p_token bigint, p_reason text, p_now timestamptz, p_next_try timestamptz)
returns table (id uuid, since timestamptz, live jsonb)
language sql
as $$
    update @@schema@@.jobs as j
       set status = 'failed', starts = greatest(j.starts - 1, 0), token_at_resume = j.token_at_resume + 1, error = p_reason, lease_expires_at = null, next_try_at = p_next_try,
           put_back_since = case when j.put_back_token = j.fencing_token - 1 then j.put_back_since else p_now end, put_back_token = j.fencing_token, rev = j.rev + 1, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id, j.put_back_since, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)
$$;

-- True while the job waits because its last start was put back, and not because one failed. A job a restore closed waits for nothing.
create or replace function @@schema@@.job_is_put_back(p_row @@schema@@.queue, p_job @@schema@@.jobs)
returns boolean
language sql
immutable
as $$
    select (p_row).ended_at is null and (p_job).status = 'failed' and (p_job).put_back_token is not distinct from (p_job).fencing_token
$$;

revoke all on function @@schema@@.job_put_back(uuid, bigint, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_put_back(uuid, bigint, text, timestamptz, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_is_put_back(@@schema@@.queue, @@schema@@.jobs) from public, anon, authenticated;
grant execute on function @@schema@@.job_is_put_back(@@schema@@.queue, @@schema@@.jobs) to @@appRole@@;

-- == where a job stands ==
-- As in version 1, and of a job that is put back since when and why.
drop function if exists @@schema@@.job_state(varchar);
drop function if exists @@schema@@.job_state_by_id(uuid);
drop function if exists @@schema@@.jobs_state_for(varchar, varchar, text, boolean);

create or replace function @@schema@@.job_state(p_dedupe_key varchar)
returns table (job_id uuid, queue varchar, job varchar, state varchar, lease_expires_at timestamptz, resume_count integer, workspace_id uuid, payload jsonb, created_at timestamptz, progress jsonb, next_try_at timestamptz, put_back_since timestamptz, put_back_reason text, parked_since timestamptz)
language sql
stable
as $$
    select coalesce(j.id, q.id), q.queue, q.job,
           @@schema@@.job_stands(q, j),
           j.lease_expires_at, coalesce(j.resume_count, 0), q.workspace_id, q.payload, q.created_at, j.progress, @@schema@@.job_next_try(q, j),
           case when @@schema@@.job_is_put_back(q, j) then j.put_back_since end, case when @@schema@@.job_is_put_back(q, j) then j.error end, j.parked_since
      from @@schema@@.queue as q
      left join @@schema@@.jobs as j on j.job_key = q.id::text
     where q.dedupe_key = p_dedupe_key
$$;

create or replace function @@schema@@.job_state_by_id(p_id uuid)
returns table (job_id uuid, queue varchar, job varchar, state varchar, lease_expires_at timestamptz, resume_count integer, workspace_id uuid, payload jsonb, created_at timestamptz, dedupe_key varchar, progress jsonb, next_try_at timestamptz, put_back_since timestamptz, put_back_reason text, parked_since timestamptz)
language sql
stable
as $$
    select coalesce(j.id, q.id), q.queue, q.job,
           @@schema@@.job_stands(q, j),
           j.lease_expires_at, coalesce(j.resume_count, 0), q.workspace_id, q.payload, q.created_at, q.dedupe_key, j.progress, @@schema@@.job_next_try(q, j),
           case when @@schema@@.job_is_put_back(q, j) then j.put_back_since end, case when @@schema@@.job_is_put_back(q, j) then j.error end, j.parked_since
      from @@schema@@.queue as q
      left join @@schema@@.jobs as j on j.job_key = q.id::text
     where q.id = p_id
        -- a job of before has an id of its own; asked this way, both ways go by an index
        or q.id = (select o.job_key::uuid from @@schema@@.jobs as o where o.id = p_id and o.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
$$;

create or replace function @@schema@@.jobs_state_for(p_queue varchar, p_field varchar, p_value text, p_include_done boolean)
returns table (job_id uuid, queue varchar, job varchar, state varchar, lease_expires_at timestamptz, resume_count integer, workspace_id uuid, payload jsonb, created_at timestamptz, dedupe_key varchar, progress jsonb, next_try_at timestamptz, put_back_since timestamptz, put_back_reason text, parked_since timestamptz)
language sql
stable
as $$
    select s.job_id, s.queue, s.job, s.state, s.lease_expires_at, s.resume_count, s.workspace_id, s.payload, s.created_at, s.dedupe_key, s.progress, s.next_try_at, s.put_back_since, s.put_back_reason, s.parked_since
      from (
        select coalesce(j.id, q.id) as job_id, q.queue, q.job,
               @@schema@@.job_stands(q, j) as state,
               j.lease_expires_at, coalesce(j.resume_count, 0) as resume_count, q.workspace_id, q.payload, q.created_at, q.dedupe_key,
               j.progress, @@schema@@.job_next_try(q, j) as next_try_at,
               case when @@schema@@.job_is_put_back(q, j) then j.put_back_since end as put_back_since, case when @@schema@@.job_is_put_back(q, j) then j.error end as put_back_reason, j.parked_since
          from @@schema@@.queue as q
          left join @@schema@@.jobs as j on j.job_key = q.id::text
         where q.queue = p_queue and q.payload ->> p_field = p_value
      ) as s
     where p_include_done or s.state <> 'done'
     order by s.created_at, s.job_id
$$;

revoke all on function @@schema@@.job_state(varchar) from public, anon, authenticated;
grant execute on function @@schema@@.job_state(varchar) to @@appRole@@;
revoke all on function @@schema@@.job_state_by_id(uuid) from public, anon, authenticated;
grant execute on function @@schema@@.job_state_by_id(uuid) to @@appRole@@;
revoke all on function @@schema@@.jobs_state_for(varchar, varchar, text, boolean) from public, anon, authenticated;
grant execute on function @@schema@@.jobs_state_for(varchar, varchar, text, boolean) to @@appRole@@;

-- == since when a job stands ==
-- Each as in the version before, but for `parked_since`: the first time the job is set aside writes it, the sweep and a new build leave it, and a person who hands the job back, or its end, takes it away.
create or replace function @@schema@@.job_park(p_id uuid, p_token bigint, p_class varchar, p_reason text, p_build varchar, p_now timestamptz, p_max integer)
returns table (alert_due boolean, given_up boolean, told boolean, live jsonb)
language sql
as $$
    update @@schema@@.jobs as j
       set status = 'failed_awaiting_fix', failure_class = p_class, error = p_reason, parked_build = p_build, parked_at = p_now, parked_since = coalesce(j.parked_since, p_now),
           given_up = j.person_only or p_class <> 'transient' or (j.sweep_pause_max is null and coalesce(j.swept_count, j.resume_count) >= p_max), starts = greatest(j.starts, 1), lease_expires_at = null, finished_at = p_now, rev = j.rev + 1, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.alerted_at is null or (j.given_up and not j.told_given_up), j.given_up, j.alerted_at is not null, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)
$$;

create or replace function @@schema@@.job_resume(p_id uuid, p_build varchar, p_sweep boolean, p_now timestamptz, p_max integer, p_pause_seconds integer)
returns table (id uuid, kind varchar, job varchar, job_key varchar, payload jsonb, resume_count integer, workspace_id uuid, correlation_id varchar, by_relay boolean, live jsonb)
language sql
as $$
    with resumed as (
    update @@schema@@.jobs as j
       set status = 'failed_awaiting_fix', resume_count = greatest(j.resume_count, (select q.resume_count from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)) + 1, starts = 0,
           swept_count = case when p_id is not null then 0 else coalesce(j.swept_count, j.resume_count) + case when p_sweep then 1 else 0 end end, token_at_resume = j.fencing_token, finished_at = null, lease_expires_at = null,
           failure_class = coalesce(j.failure_class, 'transient'), parked_at = coalesce(j.parked_at, p_now), parked_since = case when p_id is null then j.parked_since end, alerted_at = case when p_sweep then j.alerted_at end,
           given_up = false, told_given_up = p_sweep and j.told_given_up, rev = j.rev + 1, updated_at = p_now
     where (
            not p_sweep and (j.id = p_id or j.job_key = p_id::text)
            and (j.status = 'failed_awaiting_fix'
                 or (j.status in ('running', 'failed')
                     and exists (select 1 from @@schema@@.queue as q
                                  where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end and q.ended_at is not null)))
           )
        or (
            j.status = 'failed_awaiting_fix' and not j.person_only and p_id is null and not starts_with(coalesce(j.error, ''), 'JOBS_EFFECT_OUTCOME_UNKNOWN')
            and (j.starts > 0 or (j.job_key !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and j.updated_at <= p_now - interval '10 minutes'))
            and case when p_sweep then (coalesce(j.swept_count, j.resume_count) < p_max or (j.sweep_pause_max is not null and (j.failure_class = 'transient' or j.parked_build is distinct from p_build)))
                                       and (j.failure_class = 'transient' or j.parked_build is distinct from p_build)
                                       and j.parked_at <= p_now - make_interval(secs => least(p_pause_seconds * power(2, least(coalesce(j.swept_count, j.resume_count), 20)), j.sweep_pause_max))
                     else p_build is not null and j.parked_build is distinct from p_build end
           )
    returning j.id, j.kind, j.job, j.job_key, j.payload, j.resume_count, j.workspace_id, j.correlation_id, j.error, j as job_row
    ), decided as (
        delete from @@schema@@.job_effects as e using resumed as r
         where p_id is not null and starts_with(r.error, 'JOBS_EFFECT_OUTCOME_UNKNOWN') and split_part(e.key, ':', 1) = r.id::text and e.settle = 'person' and e.settled_at is null
    ), reopened as (
        update @@schema@@.queue as q set ended_at = null, resume_count = r.resume_count, sent_at = null
          from resumed as r
         where q.id = case when r.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then r.job_key::uuid end
        returning q.id, @@schema@@.job_live_of(q, r.job_row) as live
    ), unclaimed as (
        update @@schema@@.queue as q set ended_at = null, resume_count = q.resume_count + 1, sent_at = null, rev = q.rev + 1
         where q.id = p_id and q.ended_at is not null and not exists (select 1 from @@schema@@.jobs as j where j.job_key = p_id::text)
        returning q.id, q.queue, q.job, q.payload, q.resume_count, q.workspace_id, q.correlation_id, @@schema@@.job_live_of(q, null) as live
    )
    select u.id, u.queue, u.job, u.id::text::varchar, u.payload, u.resume_count, u.workspace_id, u.correlation_id, true, u.live from unclaimed as u
    union all
    select r.id, r.kind, r.job, r.job_key, r.payload, r.resume_count, r.workspace_id, r.correlation_id, o.id is not null, o.live
      from resumed as r
      left join reopened as o on o.id::text = r.job_key
$$;

create or replace function @@schema@@.job_retry(
    p_id uuid, p_queue varchar, p_job varchar, p_dedupe_key varchar, p_person_only boolean, p_by varchar, p_outcome varchar, p_now timestamptz
)
returns table (answer varchar, id uuid, by_relay boolean, live jsonb)
language plpgsql
as $$
#variable_conflict use_column
declare
    v_job @@schema@@.jobs%rowtype;
    v_row @@schema@@.queue%rowtype;
    v_row_id uuid := p_id;
    v_open boolean;
    v_lost boolean;
    v_count integer;
begin
    -- the row of the job is locked first, as every other function does
    if p_id is null then
        v_row_id := (select q.id from @@schema@@.queue as q where q.dedupe_key = p_dedupe_key and q.queue = p_queue and q.job = p_job);
        select * into v_job from @@schema@@.jobs as j where j.job_key = v_row_id::text for update;
    else
        select * into v_job from @@schema@@.jobs as j where j.id = p_id or j.job_key = p_id::text for update;
        if v_job.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
            v_row_id := v_job.job_key::uuid;
        end if;
    end if;
    select * into v_row from @@schema@@.queue as q where q.id = v_row_id for update;
    if v_job.id is null and v_row.id is null then
        return query select 'unknown-job'::varchar, null::uuid, false, null::jsonb;
        return;
    end if;
    if v_job.status = 'done' then
        return query select 'done'::varchar, v_job.id, v_row.id is not null, null::jsonb;
        return;
    end if;
    v_open := v_row.id is null or v_row.ended_at is null;
    if v_open and (v_job.id is null or (v_job.status = 'running' and v_job.lease_expires_at >= p_now) or (v_job.status = 'failed_awaiting_fix' and v_job.starts = 0)) then
        return query select 'running'::varchar, coalesce(v_job.id, v_row.id), v_row.id is not null, null::jsonb;
        return;
    end if;
    v_lost := @@schema@@.job_act_lost(v_job.id);
    if (v_lost and p_outcome is null) or (p_outcome = 'made' and not v_lost) then
        return query select (case when v_lost then 'needs-outcome' else 'no-lost-act' end)::varchar, coalesce(v_job.id, v_row.id), v_row.id is not null, null::jsonb;
        return;
    end if;
    if v_lost and p_outcome = 'made' then
        update @@schema@@.job_effects as e set settled_at = p_now, result = 'null'::jsonb, said_by = p_by
         where split_part(e.key, ':', 1) = v_job.id::text and e.settled_at is null and e.settle = 'person';
    elsif v_lost then
        delete from @@schema@@.job_effects as e where split_part(e.key, ':', 1) = v_job.id::text and e.settled_at is null and e.settle = 'person';
    end if;
    v_count := greatest(v_job.resume_count, v_row.resume_count) + 1;
    if v_job.id is not null then
        update @@schema@@.jobs as j
           set status = 'failed_awaiting_fix', resume_count = v_count, starts = 0, swept_count = 0, token_at_resume = j.fencing_token, finished_at = null, lease_expires_at = null, next_try_at = null,
               failure_class = coalesce(j.failure_class, 'transient'), parked_at = coalesce(j.parked_at, p_now), parked_since = null, alerted_at = null, given_up = false, told_given_up = false,
               person_only = j.person_only or coalesce(p_person_only, false), rev = j.rev + 1, updated_at = p_now
         where j.id = v_job.id
        returning * into v_job;
    end if;
    if v_row.id is not null then
        update @@schema@@.queue as q
           set ended_at = null, sent_at = null, resume_count = v_count, retried_by = p_by, retried_at = p_now, rev = q.rev + case when v_job.id is null then 1 else 0 end
         where q.id = v_row.id
        returning * into v_row;
    end if;
    return query select 'started'::varchar, coalesce(v_job.id, v_row.id), v_row.id is not null, case when v_row.id is not null then @@schema@@.job_live_of(v_row, v_job) end;
end;
$$;

create or replace function @@schema@@.job_complete(p_id uuid, p_token bigint, p_now timestamptz)
returns table (id uuid, live jsonb)
language sql
as $$
    -- idempotent under the token: a step that completed the job in its own transaction (`finish`) leaves it done at that token, and the runner's own complete then changes nothing
    with ended as (
        update @@schema@@.jobs as j set status = 'done', lease_expires_at = null, finished_at = p_now, parked_since = null, rev = j.rev + 1, updated_at = p_now
         where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
        returning j.id, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end) as live
    )
    select e.id, e.live from ended as e
    union all
    select j.id, null::jsonb from @@schema@@.jobs as j where j.id = p_id and j.fencing_token = p_token and j.status = 'done'
$$;

-- What a follower may see: `parkedSince` too, as long as the stretch lasts, also while the sweep tries the job again.
create or replace function @@schema@@.job_live_of(p_row @@schema@@.queue, p_job @@schema@@.jobs)
returns jsonb
language sql
stable
as $$
    select case when (p_row).principal_id is not null then jsonb_build_object(
        'jobId', coalesce((p_job).id, (p_row).id), 'principalId', (p_row).principal_id, 'root', (p_row).chain_root, 'queue', (p_row).queue, 'job', (p_row).job,
        'state', @@schema@@.job_stands(p_row, p_job), 'rev', (p_row).rev + coalesce((p_job).rev, 0), 'resumeCount', coalesce((p_job).resume_count, 0),
        'progress', (p_job).progress, 'nextTryAt', @@schema@@.job_next_try(p_row, p_job))
        || case when (p_job).parked_since is null then '{}'::jsonb else jsonb_build_object('parkedSince', (p_job).parked_since) end
        || case when @@schema@@.job_stands(p_row, p_job) <> 'parked' then '{}'::jsonb
                when @@schema@@.job_act_lost((p_job).id) then '{"waitsFor": "outcome"}'::jsonb
                when (p_job).person_only then '{"waitsFor": "person"}'::jsonb else '{}'::jsonb end end
$$;

drop function if exists @@schema@@.job_awaiting_fix();

create or replace function @@schema@@.job_awaiting_fix()
returns table (id uuid, kind varchar, job varchar, workspace_id uuid, failure_class varchar, error text, parked_at timestamptz, parked_build varchar, resume_count integer, parked_since timestamptz)
language sql
stable
as $$
    select j.id, j.kind, j.job, j.workspace_id, j.failure_class, coalesce(j.error, ''), j.parked_at, coalesce(j.parked_build, ''), j.resume_count, coalesce(j.parked_since, j.parked_at)
      from @@schema@@.jobs as j
     where j.status = 'failed_awaiting_fix'
     order by j.parked_at, j.id
$$;

revoke all on function @@schema@@.job_awaiting_fix() from public, anon, authenticated;
grant execute on function @@schema@@.job_awaiting_fix() to @@appRole@@;

-- == the second look at the open rows ==
-- As in version 1, but a job that waits for its next try is left alone until then: a broker that lost its data would else get all of them at once, and start each before its time.
create or replace function @@schema@@.queue_follow(p_batch integer, p_now timestamptz, p_sent_before timestamptz)
returns table (id uuid, queue varchar, job varchar, payload jsonb, "correlationId" varchar, "workspaceId" uuid, "notBefore" timestamptz, "createdAt" timestamptz, "resumeCount" integer)
language sql
as $$
    update @@schema@@.queue as q set sent_at = p_now
     where q.id in (
        select o.id from @@schema@@.queue as o
         where o.sent_at is not null and o.ended_at is null and o.sent_at < p_sent_before
           and not exists (select 1 from @@schema@@.jobs as j where j.job_key = o.id::text and j.status = 'failed' and j.next_try_at > p_now)
         order by o.sent_at, o.id
         limit p_batch
           for update skip locked)
    returning q.id, q.queue, q.job, q.payload, q.correlation_id, q.workspace_id, q.not_before, q.created_at, q.resume_count
$$;

-- == version ==
create or replace function @@schema@@.jobs_schema_version()
returns table (version integer, runs_from integer)
language sql
immutable
as $$
    select 3, 1
$$;
