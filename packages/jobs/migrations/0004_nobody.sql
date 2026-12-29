-- @starci/jobs, schema version 4: the jobs of no workspace are told apart from those of a workspace whose id is all zeros. A copy belongs in the migrations of the database that has version 3.
-- Before, the look for the rows to hand over marked a row of no workspace with that very id. An app whose first workspace has it got three things wrong: the jobs of that workspace were handed over
-- after it was closed, it had no limit at the broker, and the jobs of nobody waited behind its own instead of taking turns with them.
-- No table, column or function goes away, so a process that still runs the package before it goes on beside the new one.

-- == part 1: index ==
drop index if exists @@schema@@.queue_unsent_idx;
create index queue_unsent_idx on @@schema@@.queue (coalesce(workspace_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid), queue, seq) where sent_at is null and ended_at is null;

-- == part 2: functions ==

-- As in version 1; only the mark of the jobs of nobody is another.
create or replace function @@schema@@.queue_waiting(p_batch integer, p_now timestamptz, p_room integer)
returns table (id uuid, queue varchar, job varchar, payload jsonb, "correlationId" varchar, "workspaceId" uuid, "notBefore" timestamptz, "createdAt" timestamptz, "resumeCount" integer)
language plpgsql
as $$
#variable_conflict use_column
declare
    c_nobody constant uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff'; -- the largest uuid, which nothing makes; the smallest one is the workspace of an app that numbers its first so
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

-- == version ==
create or replace function @@schema@@.jobs_schema_version()
returns table (version integer, runs_from integer)
language sql
immutable
as $$
    select 4, 1
$$;
