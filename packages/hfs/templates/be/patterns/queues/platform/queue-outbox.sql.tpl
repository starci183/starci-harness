-- The outbox of the queues: a producer's business transaction writes one row here, so the job exists exactly when
-- the change commits; the relay hands each unsent row to BullMQ on the declared Redis with the row id as the job id
-- and the correlation id of the request that wrote it. A row is open until its job is over, done or parked and told
-- (contexts/code/be/queues/job-end.yaml): the relay asks the broker again for each sent row that is still open.
create table @@schema@@.queue (
    id uuid primary key default gen_random_uuid(),
    queue varchar(200) not null,
    payload jsonb not null,
    created_at timestamptz not null,
    sent_at timestamptz,
    correlation_id varchar(128) not null,
    ended_at timestamptz,
    resume_count integer not null default 0
);

create index queue_unsent_idx on @@schema@@.queue (created_at, id) where sent_at is null;
create index queue_open_idx on @@schema@@.queue (sent_at, id) where sent_at is not null and ended_at is null;

alter table @@schema@@.queue enable row level security;
alter table @@schema@@.queue force row level security;

create policy queue_@@appRole@@_select
on @@schema@@.queue for select to @@appRole@@
using (queue is not null);

create policy queue_@@appRole@@_insert
on @@schema@@.queue for insert to @@appRole@@
with check (queue is not null);

create policy queue_@@appRole@@_update
on @@schema@@.queue for update to @@appRole@@
using (queue is not null)
with check (queue is not null);

revoke all on table @@schema@@.queue from public, anon, authenticated;
grant select, insert, update on table @@schema@@.queue to @@appRole@@;

-- The outbox write, the relay's locked read of the waiting rows and its mark, called through callDbFunction of platform/database
-- (R334). The read locks the rows it returns for the caller's transaction and skips rows another relay holds.
create function @@schema@@.queue_write(p_queue varchar, p_payload jsonb, p_created_at timestamptz, p_correlation_id varchar)
returns void
language sql
as $$
    insert into @@schema@@.queue (queue, payload, created_at, correlation_id) values (p_queue, p_payload, p_created_at, p_correlation_id)
$$;

create function @@schema@@.queue_waiting(p_batch integer)
returns table (id uuid, queue varchar, payload jsonb, "correlationId" varchar)
language sql
as $$
    select q.id, q.queue, q.payload, coalesce(q.correlation_id, q.id::text)
      from @@schema@@.queue as q
     where q.sent_at is null
     order by q.created_at, q.id
     limit p_batch
       for update skip locked
$$;

create function @@schema@@.queue_mark_sent(p_ids uuid[], p_sent_at timestamptz)
returns void
language sql
as $$
    update @@schema@@.queue set sent_at = p_sent_at where id = any(p_ids)
$$;

-- The rows to ask the broker for again: open, and last handed over before p_sent_before, the longest first. Their time moves on in this one statement, so no lock is held while the
-- broker is asked, a second relay takes other rows, and each row goes behind those that wait longer.
create function @@schema@@.queue_follow(p_batch integer, p_now timestamptz, p_sent_before timestamptz)
returns table (id uuid, queue varchar, payload jsonb, "correlationId" varchar, "resumeCount" integer)
language sql
as $$
    update @@schema@@.queue as q set sent_at = p_now
     where q.id in (
        select o.id from @@schema@@.queue as o
         where o.sent_at is not null and o.ended_at is null and o.sent_at < p_sent_before
         order by o.sent_at, o.id
         limit p_batch
           for update skip locked)
    returning q.id, q.queue, q.payload, coalesce(q.correlation_id, q.id::text), q.resume_count
$$;

-- The job of the row is over. The resume number keeps a late delivery from before a resume from ending the row the resume opened again.
create function @@schema@@.queue_end(p_id uuid, p_resume_count integer, p_now timestamptz)
returns void
language sql
as $$
    update @@schema@@.queue set ended_at = p_now where id = p_id and resume_count = p_resume_count and ended_at is null
$$;

-- After a restore from a backup, before anything starts: ends every open row that was handed over before the backup, so that nothing hands it out by itself, and answers what each one
-- belonged to: the ids of its payload, never a text. A row not handed over yet stays as it is.
create function @@schema@@.queue_close_sent(p_now timestamptz)
returns table (id uuid, queue varchar, "createdAt" timestamptz, belongs jsonb)
language sql
as $$
    update @@schema@@.queue as q set ended_at = p_now
     where q.sent_at is not null and q.ended_at is null
    returning q.id, q.queue, q.created_at,
              coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(q.payload) as e where e.key ~ '(^i|_i|I)ds?$' and jsonb_typeof(e.value) in ('string', 'number', 'array')), '{}'::jsonb)
$$;

revoke all on function @@schema@@.queue_write(varchar, jsonb, timestamptz, varchar) from public;
grant execute on function @@schema@@.queue_write(varchar, jsonb, timestamptz, varchar) to @@appRole@@;
revoke all on function @@schema@@.queue_waiting(integer) from public;
grant execute on function @@schema@@.queue_waiting(integer) to @@appRole@@;
revoke all on function @@schema@@.queue_mark_sent(uuid[], timestamptz) from public;
grant execute on function @@schema@@.queue_mark_sent(uuid[], timestamptz) to @@appRole@@;
revoke all on function @@schema@@.queue_follow(integer, timestamptz, timestamptz) from public;
grant execute on function @@schema@@.queue_follow(integer, timestamptz, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.queue_end(uuid, integer, timestamptz) from public;
grant execute on function @@schema@@.queue_end(uuid, integer, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.queue_close_sent(timestamptz) from public;
grant execute on function @@schema@@.queue_close_sent(timestamptz) to @@appRole@@;
