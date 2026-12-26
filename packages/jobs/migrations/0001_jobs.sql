-- @starci/jobs, schema version 1: a copy belongs in the migrations of the database that holds the jobs, with its two placeholders filled in, the schema and the role the app connects as.
-- It needs nothing else of the app: every function below writes updated_at itself. A later version is a file of its own with only what changed.
-- The package reads the version when it starts and refuses a database that lacks it, so a copy is never edited: what an app may write itself are the two hooks below.

-- == part 1: tables ==

-- == table of the queue ==
-- `seq` is the order the rows were written in: two writes of one transaction, or of one millisecond, have the same `created_at`.
-- `principal_id` and `chain_root` say who may follow the job and by what name; a job without them is followed by nobody. `rev` counts what changed where the job stands (see job_live_of).
create table @@schema@@.queue (
    id uuid primary key default gen_random_uuid(),
    seq bigint generated always as identity,
    queue varchar(200) not null,
    job varchar(200) not null,
    payload jsonb not null,
    created_at timestamptz not null,
    sent_at timestamptz,
    correlation_id varchar(128) not null,
    dedupe_key varchar(400),
    not_before timestamptz not null,
    serial_key varchar(400),
    workspace_id uuid,
    ended_at timestamptz,
    resume_count integer not null default 0,
    principal_id varchar(200),
    chain_root varchar(200),
    rev integer not null default 0,
    constraint queue_dedupe_key_key unique (dedupe_key),
    constraint queue_dedupe_key_check check (position(':' in dedupe_key) > 0),
    constraint queue_topic_check check ((principal_id is null) = (chain_root is null) and principal_id <> '' and chain_root <> '')
);

create index queue_unsent_idx on @@schema@@.queue (coalesce(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid), queue, seq) where sent_at is null and ended_at is null;
create index queue_handed_idx on @@schema@@.queue (workspace_id, queue) where workspace_id is not null and sent_at is not null and ended_at is null;
create index queue_serial_idx on @@schema@@.queue (queue, serial_key, seq) where serial_key is not null and ended_at is null;
create index queue_workspace_idx on @@schema@@.queue (workspace_id) where workspace_id is not null;
create index queue_open_idx on @@schema@@.queue (sent_at, id) where sent_at is not null and ended_at is null;
create index queue_topic_idx on @@schema@@.queue (principal_id, chain_root, seq) where principal_id is not null;

alter table @@schema@@.queue enable row level security;
alter table @@schema@@.queue force row level security;

create policy queue_@@appRole@@_select on @@schema@@.queue for select to @@appRole@@ using (queue is not null);
create policy queue_@@appRole@@_insert on @@schema@@.queue for insert to @@appRole@@ with check (queue is not null);
create policy queue_@@appRole@@_update on @@schema@@.queue for update to @@appRole@@ using (queue is not null) with check (queue is not null);
create policy queue_@@appRole@@_delete on @@schema@@.queue for delete to @@appRole@@ using (ended_at is not null);

revoke all on table @@schema@@.queue from public, anon, authenticated;
grant select, insert, update, delete on table @@schema@@.queue to @@appRole@@;

-- == tables of the jobs ==
-- The fenced jobs: one row per delivery key. A claim bumps the fencing token and every other write of a worker carries the token it holds, so a
-- worker that lost its claim changes nothing. `starts` counts a start before its work runs, so a crash is a counted start; `job` is the name inside the queue.
create table @@schema@@.jobs (
    id uuid primary key default gen_random_uuid(),
    kind varchar(200) not null,
    job varchar(200) not null,
    job_key varchar(200) not null,
    workspace_id uuid,
    status varchar(32) not null,
    current_step varchar(200),
    fencing_token bigint not null,
    starts integer not null default 0,
    claimed_by varchar(200),
    lease_expires_at timestamptz,
    payload jsonb not null,
    correlation_id varchar(128),
    error text,
    failure_class varchar(16),
    parked_build varchar(200),
    parked_at timestamptz,
    alerted_at timestamptz,
    given_up boolean not null default false,
    told_given_up boolean not null default false,
    long_alerted_at timestamptz,
    resume_count integer not null default 0,
    person_only boolean not null default false,
    progress jsonb,
    next_try_at timestamptz,
    rev integer not null default 0,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    finished_at timestamptz,
    constraint jobs_job_key_key unique (job_key),
    constraint jobs_status_check check (status in ('running', 'failed', 'failed_awaiting_fix', 'done')),
    constraint jobs_failure_class_check check (failure_class in ('transient', 'input', 'code', 'config')),
    constraint jobs_fencing_token_check check (fencing_token >= 1)
);

create index jobs_running_idx on @@schema@@.jobs (kind, workspace_id) where status = 'running';
create index jobs_parked_idx on @@schema@@.jobs (parked_at, id) where status = 'failed_awaiting_fix';
create index jobs_done_idx on @@schema@@.jobs (finished_at) where status = 'done';

alter table @@schema@@.jobs enable row level security;
alter table @@schema@@.jobs force row level security;

create policy jobs_@@appRole@@_select on @@schema@@.jobs for select to @@appRole@@ using (kind is not null);
create policy jobs_@@appRole@@_insert on @@schema@@.jobs for insert to @@appRole@@ with check (kind is not null);
create policy jobs_@@appRole@@_update on @@schema@@.jobs for update to @@appRole@@ using (kind is not null) with check (kind is not null);
create policy jobs_@@appRole@@_delete on @@schema@@.jobs for delete to @@appRole@@ using (status = 'done');

revoke all on table @@schema@@.jobs from public, anon, authenticated;
grant select, insert, update, delete on table @@schema@@.jobs to @@appRole@@;

-- The effects ledger: the intent row of an outside act, committed before the act and settled with its result after.
create table @@schema@@.job_effects (
    key varchar(400) primary key,
    effect varchar(200) not null,
    settle varchar(16) not null,
    intent_at timestamptz not null,
    tries integer not null default 1,
    settled_at timestamptz,
    result jsonb,
    result_sealed text,
    constraint job_effects_settle_check check (settle in ('repeatable', 'confirm', 'person'))
);

alter table @@schema@@.job_effects enable row level security;
alter table @@schema@@.job_effects force row level security;

create policy job_effects_@@appRole@@_select on @@schema@@.job_effects for select to @@appRole@@ using (key is not null);
create policy job_effects_@@appRole@@_insert on @@schema@@.job_effects for insert to @@appRole@@ with check (key is not null);
create policy job_effects_@@appRole@@_update on @@schema@@.job_effects for update to @@appRole@@ using (key is not null) with check (key is not null);
create policy job_effects_@@appRole@@_delete on @@schema@@.job_effects for delete to @@appRole@@ using (key is not null);

revoke all on table @@schema@@.job_effects from public, anon, authenticated;
grant select, insert, update, delete on table @@schema@@.job_effects to @@appRole@@;

-- == part 2: functions ==

-- == hooks of the app ==
-- Two functions the app may replace in a migration of its own with `create or replace`. This file writes each only when the schema has none, and no later version writes them again.

-- True for a workspace whose jobs wait: they are neither handed out nor claimed until it answers false again.
do $hook$ begin
    if to_regprocedure('@@schema@@.job_workspace_inert(uuid)') is null then
        execute $sql$create function @@schema@@.job_workspace_inert(p_workspace_id uuid) returns boolean language sql stable as 'select false'$sql$;
    end if;
end $hook$;

-- What a job closed after a restore belonged to, beside the ids of its payload: ids only, never a text.
do $hook$ begin
    if to_regprocedure('@@schema@@.job_belongs(varchar, varchar, jsonb)') is null then
        execute $sql$create function @@schema@@.job_belongs(p_queue varchar, p_job varchar, p_payload jsonb) returns jsonb language sql stable as $body$select '{}'::jsonb$body$$sql$;
    end if;
end $hook$;

revoke all on function @@schema@@.job_workspace_inert(uuid) from public, anon, authenticated;
grant execute on function @@schema@@.job_workspace_inert(uuid) to @@appRole@@;
revoke all on function @@schema@@.job_belongs(varchar, varchar, jsonb) from public, anon, authenticated;
grant execute on function @@schema@@.job_belongs(varchar, varchar, jsonb) to @@appRole@@;

-- == where a job stands ==
-- Read from its two rows by every function that answers it, so a read and a pushed change never say it differently.

-- `closed`: a restore ended the row before its job was over; the job is neither alive nor done. A parked job with no start is one that was handed back: it waits for its turn, like a new one.
create or replace function @@schema@@.job_stands(p_row @@schema@@.queue, p_job @@schema@@.jobs)
returns varchar
language sql
immutable
as $$
    select (case when (p_job).status = 'done' then 'done'
                 when (p_job).status = 'failed_awaiting_fix' and (p_job).starts > 0 then 'parked'
                 when (p_row).ended_at is not null then 'closed'
                 when (p_job).id is null or (p_job).status = 'failed_awaiting_fix' then 'queued'
                 when (p_job).status = 'running' then 'running' else 'retrying' end)::varchar
$$;

-- When a waiting job starts at the earliest: the next try after a failed start, or the time it was written for. Null when there is none; it asks no clock, so the time may have passed.
create or replace function @@schema@@.job_next_try(p_row @@schema@@.queue, p_job @@schema@@.jobs)
returns timestamptz
language sql
immutable
as $$
    select case when (p_row).ended_at is not null then null
                when (p_job).status = 'failed' then (p_job).next_try_at
                when (p_job).id is null and (p_row).not_before > (p_row).created_at then (p_row).not_before end
$$;

-- What a follower of the job may see: ids, keys, numbers and times, never a payload, a once key or the text of an error. Null for a job nobody follows. `rev` is higher after every change.
-- Its caller hands in the rows as its own statement answered them (`returning`): a second read in that statement would still see the old ones.
create or replace function @@schema@@.job_live_of(p_row @@schema@@.queue, p_job @@schema@@.jobs)
returns jsonb
language sql
stable
as $$
    select case when (p_row).principal_id is not null then jsonb_build_object(
        'jobId', coalesce((p_job).id, (p_row).id), 'principalId', (p_row).principal_id, 'root', (p_row).chain_root, 'queue', (p_row).queue, 'job', (p_row).job,
        'state', @@schema@@.job_stands(p_row, p_job), 'rev', (p_row).rev + coalesce((p_job).rev, 0), 'resumeCount', coalesce((p_job).resume_count, 0),
        'progress', (p_job).progress, 'nextTryAt', @@schema@@.job_next_try(p_row, p_job)) end
$$;

-- The jobs of the chains a principal follows: those that are not over first, then the newest.
create or replace function @@schema@@.job_live_for(p_principal varchar, p_roots varchar[], p_limit integer)
returns table (live jsonb)
language sql
stable
as $$
    select @@schema@@.job_live_of(q, j)
      from @@schema@@.queue as q
      left join @@schema@@.jobs as j on j.job_key = q.id::text
     where q.principal_id = p_principal and q.chain_root = any(p_roots)
     order by @@schema@@.job_stands(q, j) in ('done', 'closed'), q.seq desc
     limit p_limit
$$;

revoke all on function @@schema@@.job_stands(@@schema@@.queue, @@schema@@.jobs) from public, anon, authenticated;
grant execute on function @@schema@@.job_stands(@@schema@@.queue, @@schema@@.jobs) to @@appRole@@;
revoke all on function @@schema@@.job_next_try(@@schema@@.queue, @@schema@@.jobs) from public, anon, authenticated;
grant execute on function @@schema@@.job_next_try(@@schema@@.queue, @@schema@@.jobs) to @@appRole@@;
revoke all on function @@schema@@.job_live_of(@@schema@@.queue, @@schema@@.jobs) from public, anon, authenticated;
grant execute on function @@schema@@.job_live_of(@@schema@@.queue, @@schema@@.jobs) to @@appRole@@;
revoke all on function @@schema@@.job_live_for(varchar, varchar[], integer) from public, anon, authenticated;
grant execute on function @@schema@@.job_live_for(varchar, varchar[], integer) to @@appRole@@;

-- == functions of the queue ==
-- The outbox: the write, the relay's locked read of the rows that wait and its mark, the second look at the open ones, and the end of a row.
create or replace function @@schema@@.queue_write(
    p_queue varchar, p_job varchar, p_payload jsonb, p_created_at timestamptz, p_correlation_id varchar,
    p_dedupe_key varchar, p_not_before timestamptz, p_serial_key varchar, p_workspace_id uuid, p_principal varchar default null, p_root varchar default null
)
returns table (inserted boolean, live jsonb)
language sql
as $$
    with written as (
        insert into @@schema@@.queue as q (queue, job, payload, created_at, correlation_id, dedupe_key, not_before, serial_key, workspace_id, principal_id, chain_root)
        values (p_queue, p_job, p_payload, p_created_at, p_correlation_id, p_dedupe_key, p_not_before, p_serial_key, p_workspace_id, p_principal, p_root)
        on conflict (dedupe_key) do nothing
        returning @@schema@@.job_live_of(q, null) as live
    )
    select exists (select 1 from written), (select w.live from written as w)
$$;

-- True while another job of the serial key has its turn: one that is out and not over, or an earlier one that still waits. A job is over when it is done, or parked and not resumed.
create or replace function @@schema@@.queue_serial_taken(p_id uuid, p_queue varchar, p_serial_key varchar, p_seq bigint)
returns boolean
language sql
stable
as $$
    select exists (
        select 1
          from @@schema@@.queue as o
          left join @@schema@@.jobs as j on j.job_key = o.id::text
         where o.queue = p_queue and o.serial_key = p_serial_key and o.id <> p_id and o.ended_at is null
           and case when o.sent_at is null then o.seq < p_seq
                    else j.id is null or j.status in ('running', 'failed') or (j.status = 'failed_awaiting_fix' and j.starts = 0) end)
$$;

-- The rows to hand over, locked for the caller's transaction; a row another relay holds is skipped. Workspaces take turns: the first waiting row of each goes before the second of any, so
-- one with ten thousand rows does not keep the others waiting; the jobs of nobody take turns as one more workspace. A look reads a few rows of each workspace and never the whole backlog.
-- Of one queue a workspace has at most about p_room jobs at the broker, and those that wait for their next try or for their alert beside them, up to ten times as many; the rest waits here. The broker has one line for each queue: a job
-- over the limit of its workspace is refused and comes back a moment later, and thousands of them ask faster than the workers can answer, so the line in front of everybody else would grow.
-- Relays that look at the same instant may each fill the room once.
-- Of a serial key one relay at a time hands out, and it looks again under the lock whether the key is free: a row that was written earlier may become visible later, and must not go out
-- beside the one that overtook it.
create or replace function @@schema@@.queue_waiting(p_batch integer, p_now timestamptz, p_room integer)
returns table (id uuid, queue varchar, job varchar, payload jsonb, "correlationId" varchar, "workspaceId" uuid, "notBefore" timestamptz, "createdAt" timestamptz, "resumeCount" integer)
language plpgsql
as $$
#variable_conflict use_column
declare
    c_nobody constant uuid := '00000000-0000-0000-0000-000000000000';
    c_relays constant integer := 4; -- how many relays side by side find rows of their own when one workspace has all of them
    c_retrying constant integer := 10; -- how many times the room a workspace fills at most when its jobs fail and wait for their next try, or for somebody to be told
    v_owner uuid;
    v_queue varchar;
    v_room integer;
    v_owners uuid[] := '{}';
    v_queues varchar[] := '{}';
    v_rooms integer[] := '{}';
    v_found uuid[];
    v_ids uuid[];
    v_keys bigint[];
begin
    select coalesce(q.workspace_id, c_nobody), q.queue into v_owner, v_queue from @@schema@@.queue as q
     where q.sent_at is null and q.ended_at is null order by coalesce(q.workspace_id, c_nobody), q.queue limit 1;
    while found loop
        if v_owner = c_nobody then
            v_room := p_batch * c_relays;
        elsif @@schema@@.job_workspace_inert(v_owner) then
            v_room := 0;
        else
            select least(p_room - count(*) filter (where not exists (select 1 from @@schema@@.jobs as j where j.job_key = q.id::text and j.status in ('failed', 'failed_awaiting_fix'))), p_room * c_retrying - count(*))
              into v_room from @@schema@@.queue as q
             where q.workspace_id = v_owner and q.queue = v_queue and q.sent_at is not null and q.ended_at is null;
        end if;
        if v_room > 0 then
            v_owners := v_owners || v_owner;
            v_queues := v_queues || v_queue;
            v_rooms := v_rooms || least(v_room, p_batch * c_relays);
        end if;
        select coalesce(q.workspace_id, c_nobody), q.queue into v_owner, v_queue from @@schema@@.queue as q
         where q.sent_at is null and q.ended_at is null and (coalesce(q.workspace_id, c_nobody), q.queue) > (v_owner, v_queue)
         order by coalesce(q.workspace_id, c_nobody), q.queue limit 1;
    end loop;
    select array_agg(f.id order by f.turn, f.seq) into v_found
      from (
        select w.id, w.seq, row_number() over (partition by o.owner order by w.seq) as turn
          from unnest(v_owners, v_queues, v_rooms) as o(owner, queue, room)
          cross join lateral (
            select q.id, q.seq
              from @@schema@@.queue as q
             where q.sent_at is null and q.ended_at is null and coalesce(q.workspace_id, c_nobody) = o.owner and q.queue = o.queue and q.not_before <= p_now
               and (q.serial_key is null or not @@schema@@.queue_serial_taken(q.id, q.queue, q.serial_key, q.seq))
             order by q.seq
             limit o.room
          ) as w
         order by turn, w.seq
         limit p_batch * c_relays
      ) as f;
    select array_agg(l.id order by l.place) into v_ids
      from (
        select q.id, f.place
          from unnest(v_found) with ordinality as f(id, place)
          join @@schema@@.queue as q on q.id = f.id
         where q.sent_at is null and q.ended_at is null
         order by f.place
         limit p_batch
           for update of q skip locked
      ) as l;
    if v_ids is null then
        return;
    end if;
    select array_agg(k.key) into v_keys
      from (
        select distinct hashtextextended('queue:serial:' || q.queue || ':' || q.serial_key, 0) as key
          from @@schema@@.queue as q
         where q.id = any(v_ids) and q.serial_key is not null
      ) as k
     where pg_try_advisory_xact_lock(k.key);
    return query
    select q.id, q.queue, q.job, q.payload, q.correlation_id, q.workspace_id, q.not_before, q.created_at, q.resume_count
      from @@schema@@.queue as q
     where q.id = any(v_ids)
       and (q.serial_key is null
            or (hashtextextended('queue:serial:' || q.queue || ':' || q.serial_key, 0) = any(v_keys)
                and not @@schema@@.queue_serial_taken(q.id, q.queue, q.serial_key, q.seq)))
     order by array_position(v_ids, q.id);
end;
$$;

create or replace function @@schema@@.queue_mark_sent(p_ids uuid[], p_sent_at timestamptz)
returns void
language sql
as $$
    update @@schema@@.queue set sent_at = p_sent_at where id = any(p_ids)
$$;

-- The rows to ask the broker for again: open, and last handed over before p_sent_before, the longest first. Their time moves on in this one statement, so no lock is held while the broker is
-- asked, a second relay takes other rows, and each row goes behind those that wait longer.
create or replace function @@schema@@.queue_follow(p_batch integer, p_now timestamptz, p_sent_before timestamptz)
returns table (id uuid, queue varchar, job varchar, payload jsonb, "correlationId" varchar, "workspaceId" uuid, "notBefore" timestamptz, "createdAt" timestamptz, "resumeCount" integer)
language sql
as $$
    update @@schema@@.queue as q set sent_at = p_now
     where q.id in (
        select o.id from @@schema@@.queue as o
         where o.sent_at is not null and o.ended_at is null and o.sent_at < p_sent_before
         order by o.sent_at, o.id
         limit p_batch
           for update skip locked)
    returning q.id, q.queue, q.job, q.payload, q.correlation_id, q.workspace_id, q.not_before, q.created_at, q.resume_count
$$;

-- The job of the row is over. The resume number keeps a late delivery from before a resume from ending the row the resume opened again.
create or replace function @@schema@@.queue_end(p_id uuid, p_resume_count integer, p_now timestamptz)
returns void
language sql
as $$
    update @@schema@@.queue set ended_at = p_now where id = p_id and resume_count = p_resume_count and ended_at is null
$$;

-- After a restore from a backup: ends every open row that was handed over before the backup, so that nothing hands it out by itself, and answers what each one belonged to: its once key, the ids of its
-- payload and what `job_belongs` adds, never a text. A resumed row counts as handed over although it waits for its turn again: its job started before the backup and may have run on since.
-- A row that was never handed over stays as it is.
create or replace function @@schema@@.queue_close_sent(p_now timestamptz)
returns table (id uuid, queue varchar, job varchar, "workspaceId" uuid, "createdAt" timestamptz, "dedupeKey" varchar, belongs jsonb, live jsonb)
language sql
as $$
    update @@schema@@.queue as q set ended_at = p_now, rev = q.rev + 1
     where (q.sent_at is not null or q.resume_count > 0) and q.ended_at is null
    returning q.id, q.queue, q.job, q.workspace_id, q.created_at, q.dedupe_key,
              coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(q.payload) as e where e.key ~ '(^i|_i|I)ds?$' and jsonb_typeof(e.value) in ('string', 'number', 'array')), '{}'::jsonb)
              || @@schema@@.job_belongs(q.queue, q.job, q.payload),
              coalesce((select @@schema@@.job_live_of(q, j) from @@schema@@.jobs as j where j.job_key = q.id::text), @@schema@@.job_live_of(q, null))
$$;

revoke all on function @@schema@@.queue_write(varchar, varchar, jsonb, timestamptz, varchar, varchar, timestamptz, varchar, uuid, varchar, varchar) from public, anon, authenticated;
grant execute on function @@schema@@.queue_write(varchar, varchar, jsonb, timestamptz, varchar, varchar, timestamptz, varchar, uuid, varchar, varchar) to @@appRole@@;
revoke all on function @@schema@@.queue_serial_taken(uuid, varchar, varchar, bigint) from public, anon, authenticated;
grant execute on function @@schema@@.queue_serial_taken(uuid, varchar, varchar, bigint) to @@appRole@@;
revoke all on function @@schema@@.queue_waiting(integer, timestamptz, integer) from public, anon, authenticated;
grant execute on function @@schema@@.queue_waiting(integer, timestamptz, integer) to @@appRole@@;
revoke all on function @@schema@@.queue_mark_sent(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.queue_mark_sent(uuid[], timestamptz) to @@appRole@@;
revoke all on function @@schema@@.queue_follow(integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.queue_follow(integer, timestamptz, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.queue_end(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.queue_end(uuid, integer, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.queue_close_sent(timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.queue_close_sent(timestamptz) to @@appRole@@;

-- == functions of the jobs ==
create or replace function @@schema@@.job_state(p_dedupe_key varchar)
returns table (job_id uuid, queue varchar, job varchar, state varchar, lease_expires_at timestamptz, resume_count integer, workspace_id uuid, payload jsonb, created_at timestamptz, progress jsonb, next_try_at timestamptz)
language sql
stable
as $$
    select coalesce(j.id, q.id), q.queue, q.job,
           @@schema@@.job_stands(q, j),
           j.lease_expires_at, coalesce(j.resume_count, 0), q.workspace_id, q.payload, q.created_at, j.progress, @@schema@@.job_next_try(q, j)
      from @@schema@@.queue as q
      left join @@schema@@.jobs as j on j.job_key = q.id::text
     where q.dedupe_key = p_dedupe_key
$$;

create or replace function @@schema@@.job_state_by_id(p_id uuid)
returns table (job_id uuid, queue varchar, job varchar, state varchar, lease_expires_at timestamptz, resume_count integer, workspace_id uuid, payload jsonb, created_at timestamptz, dedupe_key varchar, progress jsonb, next_try_at timestamptz)
language sql
stable
as $$
    select coalesce(j.id, q.id), q.queue, q.job,
           @@schema@@.job_stands(q, j),
           j.lease_expires_at, coalesce(j.resume_count, 0), q.workspace_id, q.payload, q.created_at, q.dedupe_key, j.progress, @@schema@@.job_next_try(q, j)
      from @@schema@@.queue as q
      left join @@schema@@.jobs as j on j.job_key = q.id::text
     where q.id = p_id
        -- a job of before has an id of its own; asked this way, both ways go by an index
        or q.id = (select o.job_key::uuid from @@schema@@.jobs as o where o.id = p_id and o.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
$$;

create or replace function @@schema@@.jobs_state_for(p_queue varchar, p_field varchar, p_value text, p_include_done boolean)
returns table (job_id uuid, queue varchar, job varchar, state varchar, lease_expires_at timestamptz, resume_count integer, workspace_id uuid, payload jsonb, created_at timestamptz, dedupe_key varchar, progress jsonb, next_try_at timestamptz)
language sql
stable
as $$
    select s.job_id, s.queue, s.job, s.state, s.lease_expires_at, s.resume_count, s.workspace_id, s.payload, s.created_at, s.dedupe_key, s.progress, s.next_try_at
      from (
        select coalesce(j.id, q.id) as job_id, q.queue, q.job,
               @@schema@@.job_stands(q, j) as state,
               j.lease_expires_at, coalesce(j.resume_count, 0) as resume_count, q.workspace_id, q.payload, q.created_at, q.dedupe_key,
               j.progress, @@schema@@.job_next_try(q, j) as next_try_at
          from @@schema@@.queue as q
          left join @@schema@@.jobs as j on j.job_key = q.id::text
         where q.queue = p_queue and q.payload ->> p_field = p_value
      ) as s
     where p_include_done or s.state <> 'done'
     order by s.created_at, s.job_id
$$;

-- A delivery of the outbox runs only while its row is open: a broker that outlived a restore may still hold a job whose row was ended or is gone. The tick of a scheduler has no row and no uuid.
-- A parked job is over until somebody resumes it: a late delivery is answered `done`, or `unalerted` when nobody was told of it yet, because the worker that set it aside died first. A resume sets `starts` to 0 and every claim raises it, so a parked row with no start is a resumed one; a park writes one at least, for a stop may have given the start back.
-- The job has the id of its outbox row, so one id names it from the write to the end. `p_principal` and `p_root` name who may follow it where the row does not say it yet: its producer did not know.
-- The insert names no index: of two first claims at once the second meets the unique id or the unique key, whichever comes first, and both send it on to the update, which finds the job held.
create or replace function @@schema@@.job_claim(
    p_kind varchar, p_job varchar, p_job_key varchar, p_worker varchar, p_lease_end timestamptz, p_payload jsonb, p_now timestamptz,
    p_workspace_id uuid, p_limit integer, p_correlation_id varchar, p_person_only boolean, p_principal varchar default null, p_root varchar default null
)
returns table (
    outcome varchar, id uuid, fencing_token bigint, current_step varchar, payload jsonb, starts integer, resume_count integer, workspace_id uuid, lease_expires_at timestamptz,
    failure_class varchar, error text, parked_build varchar, given_up boolean, told boolean, live jsonb
)
language plpgsql
as $$
#variable_conflict use_column
declare
    v_row @@schema@@.jobs%rowtype;
    v_id uuid := case when p_job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then p_job_key::uuid end;
    v_live jsonb;
    v_busy integer;
    v_open boolean := true;
begin
    if v_id is not null then
        v_open := (select q.ended_at is null from @@schema@@.queue as q where q.id = v_id);
    end if;
    -- `unknown`: the delivery names a row this database does not have
    if v_open is not true then
        return query select (case when v_open is null then 'unknown' else 'done' end)::varchar, null::uuid, null::bigint, null::varchar, null::jsonb, null::integer, null::integer, p_workspace_id, null::timestamptz, null::varchar, null::text, null::varchar, null::boolean, null::boolean, null::jsonb;
        return;
    end if;
    if p_workspace_id is not null then
        if @@schema@@.job_workspace_inert(p_workspace_id) then
            return query select 'inert'::varchar, null::uuid, null::bigint, null::varchar, null::jsonb, null::integer, null::integer, p_workspace_id, null::timestamptz, null::varchar, null::text, null::varchar, null::boolean, null::boolean, null::jsonb;
            return;
        end if;
        if p_limit is not null then
            perform pg_advisory_xact_lock(hashtextextended('jobs:slots:' || p_kind || ':' || p_workspace_id::text, 0));
            select count(*) into v_busy from @@schema@@.jobs as b
             where b.kind = p_kind and b.workspace_id = p_workspace_id and b.status = 'running' and b.lease_expires_at >= p_now and b.job_key <> p_job_key;
            if v_busy >= p_limit then
                return query select 'busy'::varchar, null::uuid, null::bigint, null::varchar, null::jsonb, null::integer, null::integer, p_workspace_id, null::timestamptz, null::varchar, null::text, null::varchar, null::boolean, null::boolean, null::jsonb;
                return;
            end if;
        end if;
    end if;
    insert into @@schema@@.jobs as j (id, kind, job, job_key, workspace_id, status, fencing_token, starts, claimed_by, lease_expires_at, payload, correlation_id, person_only, rev, created_at, updated_at)
    values (coalesce(v_id, gen_random_uuid()), p_kind, p_job, p_job_key, p_workspace_id, 'running', 1, 1, p_worker, p_lease_end, p_payload, p_correlation_id, p_person_only, 1, p_now, p_now)
    on conflict do nothing
    returning * into v_row;
    if v_row.id is null then
        update @@schema@@.jobs as j
           set fencing_token = j.fencing_token + 1, starts = j.starts + 1, claimed_by = p_worker, lease_expires_at = p_lease_end, status = 'running', error = null, next_try_at = null,
               rev = j.rev + 1, updated_at = p_now
         where j.job_key = p_job_key
           and (j.status = 'failed' or (j.status = 'failed_awaiting_fix' and j.starts = 0) or (j.status = 'running' and j.lease_expires_at < p_now))
        returning * into v_row;
    end if;
    if v_row.id is not null then
        if p_principal is not null and p_root is not null then
            update @@schema@@.queue as q set principal_id = p_principal, chain_root = p_root where q.id = v_id and q.principal_id is null;
        end if;
        v_live := (select @@schema@@.job_live_of(q, v_row) from @@schema@@.queue as q where q.id = v_id);
        return query select 'claimed'::varchar, v_row.id, v_row.fencing_token, v_row.current_step, v_row.payload, v_row.starts, v_row.resume_count, v_row.workspace_id, v_row.lease_expires_at,
               v_row.failure_class, v_row.error, v_row.parked_build, v_row.given_up, v_row.alerted_at is not null, v_live;
        return;
    end if;
    select * into v_row from @@schema@@.jobs as j where j.job_key = p_job_key;
    return query select (case when v_row.status = 'failed_awaiting_fix' and (v_row.alerted_at is null or (v_row.given_up and not v_row.told_given_up)) then 'unalerted'
                         when v_row.status in ('done', 'failed_awaiting_fix') then 'done' else 'held' end)::varchar, v_row.id, v_row.fencing_token, v_row.current_step, v_row.payload, v_row.starts, v_row.resume_count, v_row.workspace_id, v_row.lease_expires_at,
               v_row.failure_class, v_row.error, v_row.parked_build, v_row.given_up, v_row.alerted_at is not null, null::jsonb;
end;
$$;

create or replace function @@schema@@.job_heartbeat(p_id uuid, p_token bigint, p_lease_end timestamptz)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set lease_expires_at = p_lease_end
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create or replace function @@schema@@.job_advance(p_id uuid, p_token bigint, p_step varchar, p_now timestamptz)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set current_step = p_step, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id
$$;

create or replace function @@schema@@.job_complete(p_id uuid, p_token bigint, p_now timestamptz)
returns table (id uuid, live jsonb)
language sql
as $$
    -- idempotent under the token: a step that completed the job in its own transaction (`finish`) leaves it done at that token, and the runner's own complete then changes nothing
    with ended as (
        update @@schema@@.jobs as j set status = 'done', lease_expires_at = null, finished_at = p_now, rev = j.rev + 1, updated_at = p_now
         where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
        returning j.id, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end) as live
    )
    select e.id, e.live from ended as e
    union all
    select j.id, null::jsonb from @@schema@@.jobs as j where j.id = p_id and j.fencing_token = p_token and j.status = 'done'
$$;

create or replace function @@schema@@.job_fail(p_id uuid, p_token bigint, p_reason text, p_now timestamptz, p_next_try timestamptz)
returns table (id uuid, live jsonb)
language sql
as $$
    update @@schema@@.jobs as j set status = 'failed', error = p_reason, lease_expires_at = null, next_try_at = p_next_try, rev = j.rev + 1, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)
$$;

-- Gives a start back that a stopping process has let go of: a deploy is no fault of the job. The claim stays as it is and runs out, for the work may still go on in that process. Only while the job was claimed
-- less than p_max times: one that itself makes its process stop would come back for ever.
create or replace function @@schema@@.job_let_go(p_id uuid, p_token bigint, p_now timestamptz, p_max integer)
returns table (id uuid)
language sql
as $$
    update @@schema@@.jobs as j set starts = greatest(j.starts - 1, 0), updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.fencing_token < p_max and j.status = 'running'
    returning j.id
$$;

-- The fence of a domain write that must not be overtaken: locks the row of the token the caller holds, so a stale worker finds no row.
create or replace function @@schema@@.job_fence(p_id uuid, p_token bigint)
returns table (id uuid)
language sql
as $$
    select j.id from @@schema@@.jobs as j where j.id = p_id and j.fencing_token = p_token and j.status = 'running' for update
$$;

create or replace function @@schema@@.job_progress(p_id uuid, p_token bigint, p_progress jsonb, p_now timestamptz)
returns table (id uuid, live jsonb)
language sql
as $$
    update @@schema@@.jobs as j set progress = p_progress, rev = j.rev + 1, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.id, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)
$$;

-- Park, resume and list: job_park answers whether an alert is due, and job_alerted writes that it was raised, after it was. One is due when a job is set aside, and one more when the sweep
-- took it up since and will not again (`given_up`): whoever read the first one believes that the machine still tries. job_resume marks the parked jobs it selects and
-- answers each with its next resume number, so the caller hands it back under `<job_key>.r<n>`; the start count begins again. One job by id is a person's resume (any class, any
-- job); `parkedBefore` is a new build (every class, except the jobs only a person puts back); the sweep hands back, of the jobs that resume on
-- their own, those whose failure passes and those another build set aside (while two builds run side by side, the old one may take a job after the new one has started), at most p_max times
-- each, after a pause that doubles with every resume.
create or replace function @@schema@@.job_park(p_id uuid, p_token bigint, p_class varchar, p_reason text, p_build varchar, p_now timestamptz, p_max integer)
returns table (alert_due boolean, given_up boolean, told boolean, live jsonb)
language sql
as $$
    update @@schema@@.jobs as j
       set status = 'failed_awaiting_fix', failure_class = p_class, error = p_reason, parked_build = p_build, parked_at = p_now,
           given_up = j.person_only or p_class <> 'transient' or j.resume_count >= p_max, starts = greatest(j.starts, 1), lease_expires_at = null, finished_at = p_now, rev = j.rev + 1, updated_at = p_now
     where j.id = p_id and j.fencing_token = p_token and j.status = 'running'
    returning j.alerted_at is null or (j.given_up and not j.told_given_up), j.given_up, j.alerted_at is not null, (select @@schema@@.job_live_of(q, j) from @@schema@@.queue as q where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end)
$$;

create or replace function @@schema@@.job_alerted(p_id uuid, p_resume_count integer, p_now timestamptz)
returns void
language sql
as $$
    update @@schema@@.jobs as j set alerted_at = p_now, told_given_up = j.given_up, updated_at = p_now
     where j.id = p_id and j.resume_count = p_resume_count and j.status = 'failed_awaiting_fix'
$$;

-- A resumed job is open again and not handed over yet: the relay hands it out in its turn, as `<id>.r<n>`, so it keeps its place among the jobs of its serial key. The tick of a scheduler has
-- no row in the queue (`by_relay` is false): the caller hands that one back itself. A person who names a job that was set aside because the outcome of an act was lost has decided to act
-- again: the open intent goes. A new build and the sweep decide no such thing and leave the job where it is. They also leave alone what is resumed already and waits for its start: the processes of a new build start
-- together, and each would count one resume more; only a tick that did not reach the broker is taken up once more, after a while.
-- A person may name a job by its own id or by the id of its row, and also one a restore closed (`queue_close_sent`): it is opened again, for it was the closing that ended it and not the job.
create or replace function @@schema@@.job_resume(p_id uuid, p_build varchar, p_sweep boolean, p_now timestamptz, p_max integer, p_pause_seconds integer)
returns table (id uuid, kind varchar, job varchar, job_key varchar, payload jsonb, resume_count integer, workspace_id uuid, correlation_id varchar, by_relay boolean, live jsonb)
language sql
as $$
    with resumed as (
    update @@schema@@.jobs as j
       set status = 'failed_awaiting_fix', resume_count = j.resume_count + 1, starts = 0, finished_at = null, lease_expires_at = null,
           failure_class = coalesce(j.failure_class, 'transient'), parked_at = coalesce(j.parked_at, p_now), alerted_at = case when p_sweep then j.alerted_at end,
           given_up = false, told_given_up = p_sweep and j.told_given_up, rev = j.rev + 1, updated_at = p_now
     where (
            (j.id = p_id or j.job_key = p_id::text)
            and (j.status = 'failed_awaiting_fix'
                 or (j.status in ('running', 'failed')
                     and exists (select 1 from @@schema@@.queue as q
                                  where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end and q.ended_at is not null)))
           )
        or (
            j.status = 'failed_awaiting_fix' and not j.person_only and p_id is null and not starts_with(coalesce(j.error, ''), 'JOBS_EFFECT_OUTCOME_UNKNOWN')
            and (j.starts > 0 or (j.job_key !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and j.updated_at <= p_now - interval '10 minutes'))
            and case when p_sweep then (j.failure_class = 'transient' or j.parked_build is distinct from p_build) and j.resume_count < p_max
                                       and j.parked_at <= p_now - make_interval(secs => p_pause_seconds * power(2, j.resume_count))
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

-- The parked ticks nobody was told of, though their worker had the time: a job of the outbox is followed until its alert is out, and a tick has no row to follow.
create or replace function @@schema@@.job_unalerted_ticks(p_now timestamptz)
returns table (id uuid, kind varchar, job varchar, job_key varchar, payload jsonb, resume_count integer, workspace_id uuid, correlation_id varchar, by_relay boolean)
language sql
stable
as $$
    select j.id, j.kind, j.job, j.job_key, j.payload, j.resume_count, j.workspace_id, j.correlation_id, false
      from @@schema@@.jobs as j
     where j.status = 'failed_awaiting_fix' and (j.alerted_at is null or (j.given_up and not j.told_given_up)) and j.starts > 0 and j.parked_at <= p_now - interval '5 minutes'
       and j.job_key !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     order by j.parked_at, j.id
     limit 100
$$;

-- A job that has run for very long is told of once in its life: due until job_long_alerted wrote that somebody was told.
create or replace function @@schema@@.job_long_alert_due(p_id uuid, p_token bigint)
returns table (id uuid)
language sql
stable
as $$
    select j.id from @@schema@@.jobs as j where j.id = p_id and j.fencing_token = p_token and j.status = 'running' and j.long_alerted_at is null
$$;

create or replace function @@schema@@.job_long_alerted(p_id uuid, p_now timestamptz)
returns void
language sql
as $$
    update @@schema@@.jobs set long_alerted_at = p_now where id = p_id
$$;

create or replace function @@schema@@.job_awaiting_fix()
returns table (id uuid, kind varchar, job varchar, workspace_id uuid, failure_class varchar, error text, parked_at timestamptz, parked_build varchar, resume_count integer)
language sql
stable
as $$
    select j.id, j.kind, j.job, j.workspace_id, j.failure_class, coalesce(j.error, ''), j.parked_at, coalesce(j.parked_build, ''), j.resume_count
      from @@schema@@.jobs as j
     where j.status = 'failed_awaiting_fix'
     order by j.parked_at, j.id
$$;

-- The effects ledger: the intent before the act, its result after, its release when the act failed for sure.
create or replace function @@schema@@.job_effect_begin(p_key varchar, p_effect varchar, p_settle varchar, p_now timestamptz)
returns table (state varchar, result jsonb, sealed text)
language plpgsql
as $$
#variable_conflict use_column
declare
    v_row @@schema@@.job_effects%rowtype;
begin
    insert into @@schema@@.job_effects (key, effect, settle, intent_at) values (p_key, p_effect, p_settle, p_now) on conflict (key) do nothing;
    if found then
        return query select 'new'::varchar, null::jsonb, null::text;
        return;
    end if;
    -- a try after a lost one is a try of its own, unless only a person decides it: then nothing acts now
    update @@schema@@.job_effects as e set tries = e.tries + 1 where e.key = p_key and e.settled_at is null and p_settle <> 'person';
    select * into v_row from @@schema@@.job_effects as e where e.key = p_key;
    return query select (case when v_row.settled_at is null then 'unknown' else 'settled' end)::varchar, v_row.result, v_row.result_sealed;
end;
$$;

create or replace function @@schema@@.job_effect_settle(p_key varchar, p_result jsonb, p_sealed text, p_now timestamptz)
returns void
language sql
as $$
    update @@schema@@.job_effects set settled_at = p_now, result = p_result, result_sealed = p_sealed where key = p_key
$$;

-- Only the intent of a first try goes: the refusal of a later one says nothing of the request that was lost before it and may still arrive, nor of the try of a worker that took the job over.
create or replace function @@schema@@.job_effect_release(p_key varchar)
returns void
language sql
as $$
    delete from @@schema@@.job_effects where key = p_key and tries = 1 and settled_at is null
$$;

-- Only a row whose job is over is deleted.
create or replace function @@schema@@.job_prune_by_kind(p_now timestamptz, p_batch integer, p_policy jsonb)
returns table (queue_rows bigint, job_rows bigint, effect_rows bigint)
language sql
as $$
    with candidates as (
        select j.id, j.job_key, j.kind
          from @@schema@@.jobs as j
         where j.status = 'done'
           and j.finished_at < p_now - make_interval(days => coalesce(
               (p_policy -> 'days' ->> j.kind)::integer, (p_policy ->> 'defaultDays')::integer))
           and coalesce((p_policy -> 'days' ->> j.kind)::integer, (p_policy ->> 'defaultDays')::integer) >= 1
           and not exists (
               select 1 from @@schema@@.queue as q
                where q.id = case when j.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then j.job_key::uuid end
                  and (q.ended_at is null or q.queue <> j.kind)
           )
           -- a job that is done starts no more, so of an act without an answer only a person can still say what became of it
           and not exists (
               select 1 from @@schema@@.job_effects as e
                where e.settled_at is null and e.settle = 'person' and split_part(e.key, ':', 1) = j.id::text
           )
         order by j.finished_at, j.id
         limit least(2000, greatest(0, p_batch))
         for update of j skip locked
    ), removed_queue as (
        delete from @@schema@@.queue as q using candidates as c
         where q.id = case when c.job_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then c.job_key::uuid end and q.queue = c.kind and q.ended_at is not null
         returning q.id
    ), removed_effects as (
        delete from @@schema@@.job_effects as e using candidates as c
         where split_part(e.key, ':', 1) = c.id::text and (e.settled_at is not null or e.settle <> 'person')
         returning e.key
    ), removed_jobs as (
        delete from @@schema@@.jobs as j using candidates as c
         where j.id = c.id and j.status = 'done'
         returning j.id
    )
    select (select count(*) from removed_queue), (select count(*) from removed_jobs),
           (select count(*) from removed_effects);
$$;

revoke all on function @@schema@@.job_state(varchar) from public, anon, authenticated;
grant execute on function @@schema@@.job_state(varchar) to @@appRole@@;
revoke all on function @@schema@@.job_state_by_id(uuid) from public, anon, authenticated;
grant execute on function @@schema@@.job_state_by_id(uuid) to @@appRole@@;
revoke all on function @@schema@@.jobs_state_for(varchar, varchar, text, boolean) from public, anon, authenticated;
grant execute on function @@schema@@.jobs_state_for(varchar, varchar, text, boolean) to @@appRole@@;
revoke all on function @@schema@@.job_claim(varchar, varchar, varchar, varchar, timestamptz, jsonb, timestamptz, uuid, integer, varchar, boolean, varchar, varchar) from public, anon, authenticated;
grant execute on function @@schema@@.job_claim(varchar, varchar, varchar, varchar, timestamptz, jsonb, timestamptz, uuid, integer, varchar, boolean, varchar, varchar) to @@appRole@@;
revoke all on function @@schema@@.job_heartbeat(uuid, bigint, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_heartbeat(uuid, bigint, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_advance(uuid, bigint, varchar, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_advance(uuid, bigint, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_complete(uuid, bigint, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_complete(uuid, bigint, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_fail(uuid, bigint, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_fail(uuid, bigint, text, timestamptz, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_let_go(uuid, bigint, timestamptz, integer) from public, anon, authenticated;
grant execute on function @@schema@@.job_let_go(uuid, bigint, timestamptz, integer) to @@appRole@@;
revoke all on function @@schema@@.job_fence(uuid, bigint) from public, anon, authenticated;
grant execute on function @@schema@@.job_fence(uuid, bigint) to @@appRole@@;
revoke all on function @@schema@@.job_progress(uuid, bigint, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_progress(uuid, bigint, jsonb, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_park(uuid, bigint, varchar, text, varchar, timestamptz, integer) from public, anon, authenticated;
grant execute on function @@schema@@.job_park(uuid, bigint, varchar, text, varchar, timestamptz, integer) to @@appRole@@;
revoke all on function @@schema@@.job_alerted(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_alerted(uuid, integer, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_resume(uuid, varchar, boolean, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function @@schema@@.job_resume(uuid, varchar, boolean, timestamptz, integer, integer) to @@appRole@@;
revoke all on function @@schema@@.job_unalerted_ticks(timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_unalerted_ticks(timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_long_alert_due(uuid, bigint) from public, anon, authenticated;
grant execute on function @@schema@@.job_long_alert_due(uuid, bigint) to @@appRole@@;
revoke all on function @@schema@@.job_long_alerted(uuid, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_long_alerted(uuid, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_awaiting_fix() from public, anon, authenticated;
grant execute on function @@schema@@.job_awaiting_fix() to @@appRole@@;
revoke all on function @@schema@@.job_effect_begin(varchar, varchar, varchar, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_begin(varchar, varchar, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_effect_settle(varchar, jsonb, text, timestamptz) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_settle(varchar, jsonb, text, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.job_effect_release(varchar) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_release(varchar) to @@appRole@@;
revoke all on function @@schema@@.job_prune_by_kind(timestamptz, integer, jsonb) from public, anon, authenticated;
grant execute on function @@schema@@.job_prune_by_kind(timestamptz, integer, jsonb) to @@appRole@@;

-- == version ==
-- What the package reads when it starts: the version of these functions, and the oldest version the package may need and still run on them.
create or replace function @@schema@@.jobs_schema_version()
returns table (version integer, runs_from integer)
language sql
immutable
as $$
    select 1, 1
$$;

revoke all on function @@schema@@.jobs_schema_version() from public, anon, authenticated;
grant execute on function @@schema@@.jobs_schema_version() to @@appRole@@;
