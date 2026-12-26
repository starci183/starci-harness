-- @starci/jobs, schema version 2: a person starts a stopped job again. A copy belongs in the migrations of the database that holds the jobs, after version 1, with the same two placeholders filled in.
-- It only adds: no table, column or function of version 1 goes away, so a process that still runs the package before it goes on beside the new one. The functions written again have the parameters and the answer they had.

-- == part 1: tables ==
-- Who started the job again last, and when.
alter table @@schema@@.queue
    add column if not exists retried_by varchar(200),
    add column if not exists retried_at timestamptz;

-- `swept_count`: how often the sweep handed the job back since a person last did; null: not counted yet, and `resume_count` stands for it. `token_at_resume`: the token when the job was last handed back. `sweep_pause_max`: the longest pause between two sweeps of a job they hand back without limit, in seconds; null: they do it a few times.
alter table @@schema@@.jobs
    add column if not exists swept_count integer,
    add column if not exists token_at_resume bigint not null default 0,
    add column if not exists sweep_pause_max integer;

-- `round`: the resume number of the job when the act was announced; an answer that belongs to an earlier round changes nothing. `said_by`: the person who said that the act was made, for its answer was lost.
alter table @@schema@@.job_effects
    add column if not exists round integer not null default 0,
    add column if not exists said_by varchar(200);

create index if not exists job_effects_lost_idx on @@schema@@.job_effects (split_part(key, ':', 1)) where settled_at is null and settle = 'person';

-- == part 2: functions ==

-- == where a job stands ==
-- True when the answer of an act of the job was lost and only a person can say what became of it.
create or replace function @@schema@@.job_act_lost(p_job_id uuid)
returns boolean
language sql
stable
as $$
    select exists (select 1 from @@schema@@.job_effects as e where split_part(e.key, ':', 1) = p_job_id::text and e.settled_at is null and e.settle = 'person')
$$;

-- As in version 1, and of a stopped job nobody but a person starts again it says so (`waitsFor`): `outcome` when the person has to say first what became of an act, else `person`.
create or replace function @@schema@@.job_live_of(p_row @@schema@@.queue, p_job @@schema@@.jobs)
returns jsonb
language sql
stable
as $$
    select case when (p_row).principal_id is not null then jsonb_build_object(
        'jobId', coalesce((p_job).id, (p_row).id), 'principalId', (p_row).principal_id, 'root', (p_row).chain_root, 'queue', (p_row).queue, 'job', (p_row).job,
        'state', @@schema@@.job_stands(p_row, p_job), 'rev', (p_row).rev + coalesce((p_job).rev, 0), 'resumeCount', coalesce((p_job).resume_count, 0),
        'progress', (p_job).progress, 'nextTryAt', @@schema@@.job_next_try(p_row, p_job))
        || case when @@schema@@.job_stands(p_row, p_job) <> 'parked' then '{}'::jsonb
                when @@schema@@.job_act_lost((p_job).id) then '{"waitsFor": "outcome"}'::jsonb
                when (p_job).person_only then '{"waitsFor": "person"}'::jsonb else '{}'::jsonb end end
$$;

revoke all on function @@schema@@.job_act_lost(uuid) from public, anon, authenticated;
grant execute on function @@schema@@.job_act_lost(uuid) to @@appRole@@;

-- == functions of the jobs ==
-- `job_claim` for a delivery that says which resume handed it over. One from before the last resume is over: the job has another delivery since, and two of them would spend its starts twice as fast.
create or replace function @@schema@@.job_take(
    p_kind varchar, p_job varchar, p_job_key varchar, p_worker varchar, p_lease_end timestamptz, p_payload jsonb, p_now timestamptz,
    p_workspace_id uuid, p_limit integer, p_correlation_id varchar, p_person_only boolean, p_principal varchar, p_root varchar, p_resume_count integer, p_sweep_pause_max integer
)
returns table (
    outcome varchar, id uuid, fencing_token bigint, current_step varchar, payload jsonb, starts integer, resume_count integer, workspace_id uuid, lease_expires_at timestamptz,
    failure_class varchar, error text, parked_build varchar, given_up boolean, told boolean, live jsonb
)
language plpgsql
as $$
#variable_conflict use_column
begin
    if p_resume_count < coalesce(
        (select q.resume_count from @@schema@@.queue as q where q.id = case when p_job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_job_key::uuid end),
        (select j.resume_count from @@schema@@.jobs as j where j.job_key = p_job_key)) then
        return query select 'outdated'::varchar, null::uuid, null::bigint, null::varchar, null::jsonb, null::integer, null::integer, p_workspace_id, null::timestamptz, null::varchar, null::text, null::varchar, null::boolean, null::boolean, null::jsonb;
        return;
    end if;
    return query select * from @@schema@@.job_claim(p_kind, p_job, p_job_key, p_worker, p_lease_end, p_payload, p_now, p_workspace_id, p_limit, p_correlation_id, p_person_only, p_principal, p_root);
    update @@schema@@.jobs as j set sweep_pause_max = p_sweep_pause_max where j.job_key = p_job_key and j.status = 'running' and j.sweep_pause_max is distinct from p_sweep_pause_max;
end;
$$;

-- A person starts a job again, in the transaction of the caller: by its id or that of its row, or else by the once key it was written with. It takes a job that is set aside, one that waits between two
-- tries, one whose worker let its claim run out and one a restore closed; it goes on where it stood, with every start of its ladder and the same payload, and the relay hands it out after the commit.
-- Only one of two presses starts it, for the second waits for the row and then finds a job that waits for its turn. An act whose answer was lost is asked for first: `made` keeps it as done, `notMade` lets it be made
-- again in a new round. `made` where nothing is lost any more starts nothing: the act would be made against the word of the person.
-- A tick has no row the relay could hand out (`by_relay` is false): the caller asks a worker to give it to the broker.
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
               failure_class = coalesce(j.failure_class, 'transient'), parked_at = coalesce(j.parked_at, p_now), alerted_at = null, given_up = false, told_given_up = false,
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

-- As in version 1, but p_max counts the claims since the job was last handed back: a person who started it again and again would else have used up what a deploy may give back.
create or replace function @@schema@@.job_let_go(p_id uuid, p_token bigint, p_now timestamptz, p_max integer)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set starts = greatest(j.starts - 1, 0), updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.fencing_token - j.token_at_resume < p_max and j.status = 'running'
    returning j.id
$$;

-- As in version 1, but p_max counts what the sweep did since a person last started the job, and not what people and new builds did.
create or replace function @@schema@@.job_park(p_id uuid, p_token bigint, p_class varchar, p_reason text, p_build varchar, p_now timestamptz, p_max integer)
returns table (alert_due boolean, given_up boolean, told boolean, live jsonb)
language sql
as $$
    update @@schema@@.jobs as j
       set status = 'failed_awaiting_fix', failure_class = p_class, error = p_reason, parked_build = p_build, parked_at = p_now,
           given_up = j.person_only or p_class <> 'transient' or (j.sweep_pause_max is null and coalesce(j.swept_count, j.resume_count) >= p_max), starts = greatest(j.starts, 1), lease_expires_at = null, finished_at = p_now, rev = j.rev + 1, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.alerted_at is null or (j.given_up and not j.told_given_up), j.given_up, j.alerted_at is not null, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)
$$;

-- As in version 1, but p_max and the pause count what the sweep did since a person last started the job, and the number of the resume is never one the row of the queue had before.
-- A job with sweep_pause_max is handed back by the sweep without a limit while its failure may pass, and no pause of it is longer than that.
create or replace function @@schema@@.job_resume(p_id uuid, p_build varchar, p_sweep boolean, p_now timestamptz, p_max integer, p_pause_seconds integer)
returns table (id uuid, kind varchar, job varchar, job_key varchar, payload jsonb, resume_count integer, workspace_id uuid, correlation_id varchar, by_relay boolean, live jsonb)
language sql
as $$
    with resumed as (
    update @@schema@@.jobs as j
       set status = 'failed_awaiting_fix', resume_count = greatest(j.resume_count, (select q.resume_count from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)) + 1, starts = 0,
           swept_count = case when p_id is not null then 0 else coalesce(j.swept_count, j.resume_count) + case when p_sweep then 1 else 0 end end, token_at_resume = j.fencing_token, finished_at = null, lease_expires_at = null,
           failure_class = coalesce(j.failure_class, 'transient'), parked_at = coalesce(j.parked_at, p_now), alerted_at = case when p_sweep then j.alerted_at end,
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

-- == functions of the acts ==
-- The announcement of an act. `outdated`: the worker holds a token that is no longer the job's, or the job was handed back since, so it acts no more; a job it has itself ended may still act. `said`: a person said
-- that the act was made, and its answer is not known.
create or replace function @@schema@@.job_effect_open(p_key varchar, p_effect varchar, p_settle varchar, p_token bigint, p_now timestamptz)
returns table (state varchar, result jsonb, sealed text, round integer, said boolean)
language plpgsql
as $$
#variable_conflict use_column
declare
    v_job @@schema@@.jobs%rowtype;
    v_row @@schema@@.job_effects%rowtype;
    v_new boolean;
begin
    select * into v_job from @@schema@@.jobs as j where j.id = case when split_part(p_key, ':', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(p_key, ':', 1)::uuid end;
    if p_token is not null and (v_job.id is null or v_job.fencing_token <> p_token or v_job.status not in ('running', 'done')) then
        return query select 'outdated'::varchar, null::jsonb, null::text, null::integer, false;
        return;
    end if;
    insert into @@schema@@.job_effects (key, effect, settle, intent_at, round) values (p_key, p_effect, p_settle, p_now, coalesce(v_job.resume_count, 0)) on conflict (key) do nothing;
    v_new := found;
    if not v_new then
        -- a try after a lost one is a try of its own, unless only a person decides it: then nothing acts now
        update @@schema@@.job_effects as e set tries = e.tries + 1 where e.key = p_key and e.settled_at is null and p_settle <> 'person';
    end if;
    select * into v_row from @@schema@@.job_effects as e where e.key = p_key;
    return query select (case when v_new then 'new' when v_row.settled_at is null then 'unknown' else 'settled' end)::varchar, v_row.result, v_row.result_sealed, v_row.round, v_row.said_by is not null;
end;
$$;

-- Keeps the answer of the act of this round. No row back: a person has said meanwhile what became of it, and the word stands.
create or replace function @@schema@@.job_effect_keep(p_key varchar, p_round integer, p_result jsonb, p_sealed text, p_now timestamptz)
returns table (key varchar)
language sql
as $$
    update @@schema@@.job_effects as e set settled_at = p_now, result = p_result, result_sealed = p_sealed
     where e.key = p_key and e.round = p_round and e.said_by is null
    returning e.key
$$;

-- Takes the announcement of this round back, for the act was not made; only that of a first try, as `job_effect_release` does.
create or replace function @@schema@@.job_effect_undo(p_key varchar, p_round integer)
returns void
language sql
as $$
    delete from @@schema@@.job_effects as e where e.key = p_key and e.round = p_round and e.tries = 1 and e.settled_at is null
$$;

revoke all on function @@schema@@.job_take(varchar, varchar, varchar, varchar, timestamptz, jsonb, timestamptz, uuid, integer, varchar, boolean, varchar, varchar, integer, integer) from public, anon, authenticated;
grant execute on function @@schema@@.job_take(varchar, varchar, varchar, varchar, timestamptz, jsonb, timestamptz, uuid, integer, varchar, boolean, varchar, varchar, integer, integer) to @@appRole@@;
revoke all on function @@schema@@.job_retry(uuid, varchar, varchar, varchar, boolean, varchar, varchar, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_retry(uuid, varchar, varchar, varchar, boolean, varchar, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_effect_open(varchar, varchar, varchar, bigint, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_open(varchar, varchar, varchar, bigint, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_effect_keep(varchar, integer, jsonb, text, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_keep(varchar, integer, jsonb, text, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_effect_undo(varchar, integer) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_undo(varchar, integer) to @@appRole@@;

-- == version ==
create or replace function @@schema@@.jobs_schema_version()
returns table (version integer, runs_from integer)
language sql
immutable
as $$
    select 2, 1
$$;
