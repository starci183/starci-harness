-- @starci/bus, schema version 1: a copy belongs in the migrations of every database whose outbox the bus relays, with its two placeholders filled in, the schema and the role the app connects as.
-- A later version is a file of its own with only what changed. The relay reads the version when it starts and refuses a database that lacks it, so a copy is never edited.

-- One row for each consumer that is owed an event: written by the relay before it hands the event over, and deleted when that consumer has said that it handled it. So the table holds only
-- what is under way or was set aside. The envelope is kept as it was sent: what is sent again is the same event, whatever has become of its outbox row.
-- `due_at`: when the relay looks at the row next. `sends`: how often it was sent since the consumer was last heard. `tries` and `outages`: the failures an in-process consumer reported.
-- `parked_by`: `consumer` when the consumer set the event aside and told of it itself, `relay` when the relay did; without a `failure_class` the consumer was never heard.
create table @@schema@@.owed_events (
    event_id varchar(200) not null,
    consumer varchar(200) not null,
    envelope jsonb not null,
    opened_at timestamptz not null,
    due_at timestamptz not null,
    sends integer not null default 1,
    tries integer not null default 0,
    outages integer not null default 0,
    resume_count integer not null default 0,
    parked_at timestamptz,
    parked_by varchar(16),
    parked_build varchar(200),
    failure_class varchar(16),
    reason text,
    alerted_at timestamptz,
    constraint owed_events_pkey primary key (event_id, consumer),
    constraint owed_events_parked_by_check check (parked_by in ('consumer', 'relay')),
    constraint owed_events_failure_class_check check (failure_class in ('transient', 'input', 'code', 'config')),
    constraint owed_events_parked_check check ((parked_at is null) = (parked_by is null))
);

create index owed_events_due_idx on @@schema@@.owed_events (due_at) where parked_at is null;
create index owed_events_untold_idx on @@schema@@.owed_events (due_at) where parked_at is not null and alerted_at is null;
create index owed_events_parked_idx on @@schema@@.owed_events (consumer, parked_at) where parked_at is not null;

alter table @@schema@@.owed_events enable row level security;
alter table @@schema@@.owed_events force row level security;

create policy owed_events_@@appRole@@_select on @@schema@@.owed_events for select to @@appRole@@ using (event_id is not null);
create policy owed_events_@@appRole@@_insert on @@schema@@.owed_events for insert to @@appRole@@ with check (event_id is not null);
create policy owed_events_@@appRole@@_update on @@schema@@.owed_events for update to @@appRole@@ using (event_id is not null) with check (event_id is not null);
create policy owed_events_@@appRole@@_delete on @@schema@@.owed_events for delete to @@appRole@@ using (event_id is not null);

revoke all on table @@schema@@.owed_events from public;
grant select, insert, update, delete on table @@schema@@.owed_events to @@appRole@@;

-- Opens a row for each consumer of each event: `p_events` is an array of {envelope, consumers}. An event that is handed over a second time keeps the rows it has.
create function @@schema@@.owed_events_open(p_events jsonb, p_now timestamptz, p_due_at timestamptz)
returns void
language sql
as $$
    insert into @@schema@@.owed_events (event_id, consumer, envelope, opened_at, due_at)
    select e.value -> 'envelope' ->> 'id', c.value, e.value -> 'envelope', p_now, p_due_at
      from jsonb_array_elements(p_events) as e
      cross join lateral jsonb_array_elements_text(e.value -> 'consumers') as c
    on conflict (event_id, consumer) do nothing
$$;

-- The rows to look at now, the longest due first. Their time moves on in this one statement, so a second relay takes other rows and one that dies leaves them to the next look.
create function @@schema@@.owed_events_take(p_now timestamptz, p_held_until timestamptz, p_limit integer)
returns setof @@schema@@.owed_events
language sql
as $$
    update @@schema@@.owed_events as o set due_at = p_held_until
     where (o.event_id, o.consumer) in (
        select d.event_id, d.consumer from @@schema@@.owed_events as d
         where d.parked_at is null and d.due_at <= p_now
         order by d.due_at, d.event_id, d.consumer
         limit p_limit
           for update skip locked)
    returning o.*
$$;

create function @@schema@@.owed_events_read(p_event_id varchar, p_consumer varchar)
returns setof @@schema@@.owed_events
language sql
stable
as $$
    select o.* from @@schema@@.owed_events as o where o.event_id = p_event_id and o.consumer = p_consumer
$$;

-- Writes the counts of an open row and when to look at it next.
create function @@schema@@.owed_events_wait(p_event_id varchar, p_consumer varchar, p_sends integer, p_tries integer, p_outages integer, p_due_at timestamptz)
returns void
language sql
as $$
    update @@schema@@.owed_events set sends = p_sends, tries = p_tries, outages = p_outages, due_at = p_due_at
     where event_id = p_event_id and consumer = p_consumer and parked_at is null
$$;

-- The consumer is done with the event.
create function @@schema@@.owed_events_end(p_event_id varchar, p_consumer varchar)
returns void
language sql
as $$
    delete from @@schema@@.owed_events where event_id = p_event_id and consumer = p_consumer
$$;

-- Sets a row aside. When the relay does it, the same write says that nobody was told yet; a consumer has told of it itself, and
-- its word replaces that it was not heard.
create function @@schema@@.owed_events_park(
    p_event_id varchar, p_consumer varchar, p_by varchar, p_failure_class varchar, p_reason text, p_build varchar, p_tries integer, p_resume_count integer, p_now timestamptz
)
returns void
language sql
as $$
    update @@schema@@.owed_events
       set parked_at = p_now, parked_by = p_by, parked_build = p_build, failure_class = p_failure_class, reason = p_reason, tries = p_tries,
           resume_count = greatest(resume_count, p_resume_count), due_at = p_now, alerted_at = case when p_by = 'consumer' then p_now end
     where event_id = p_event_id and consumer = p_consumer
       and (parked_at is null or (p_by = 'consumer' and parked_by = 'relay' and failure_class is null))
$$;

-- The rows that were set aside and whose alert is still due, held until `p_held_until` for the relay that asks. `known`: the silence of this consumer was told of before and lasts.
create function @@schema@@.owed_events_untold(p_now timestamptz, p_held_until timestamptz, p_limit integer)
returns table (event_id varchar, consumer varchar, envelope jsonb, tries integer, resume_count integer, parked_build varchar, failure_class varchar, reason text, opened_at timestamptz, known boolean)
language sql
as $$
    update @@schema@@.owed_events as o set due_at = p_held_until
     where (o.event_id, o.consumer) in (
        select d.event_id, d.consumer from @@schema@@.owed_events as d
         where d.parked_at is not null and d.alerted_at is null and d.due_at <= p_now
         order by d.opened_at, d.event_id, d.consumer
         limit p_limit
           for update skip locked)
    returning o.event_id, o.consumer, o.envelope, o.tries, o.resume_count, o.parked_build, o.failure_class, o.reason, o.opened_at,
              exists (select 1 from @@schema@@.owed_events as k
                       where k.consumer = o.consumer and k.parked_by = 'relay' and k.failure_class is null and k.alerted_at is not null)
$$;

create function @@schema@@.owed_events_told(p_event_id varchar, p_consumer varchar, p_now timestamptz)
returns void
language sql
as $$
    update @@schema@@.owed_events set alerted_at = p_now where event_id = p_event_id and consumer = p_consumer and parked_at is not null
$$;

create function @@schema@@.owed_events_parked()
returns setof @@schema@@.owed_events
language sql
stable
as $$
    select o.* from @@schema@@.owed_events as o where o.parked_at is not null order by o.parked_at, o.event_id, o.consumer
$$;

-- How many events each consumer is owed, and how many of its events are set aside.
create function @@schema@@.owed_events_state()
returns table (consumer varchar, pending integer, parked integer)
language sql
stable
as $$
    select o.consumer, count(*) filter (where o.parked_at is null)::integer, count(*) filter (where o.parked_at is not null)::integer
      from @@schema@@.owed_events as o
     group by o.consumer
     order by o.consumer
$$;

-- Hands back what was set aside, so that the relay sends it at its next look: with `p_build` what another build set aside, else what a person names. An event its consumer set aside is only
-- asked for by a new build: the consumer hands it back itself, or answers again that it holds it. A person's word reaches the consumer as one more resume.
create function @@schema@@.owed_events_hand_back(p_build varchar, p_event_id varchar, p_consumer varchar, p_now timestamptz)
returns integer
language sql
as $$
    with handed as (
        update @@schema@@.owed_events as o
           set parked_at = null, parked_by = null, parked_build = null, failure_class = null, reason = null, alerted_at = null, sends = 0, tries = 0, outages = 0, due_at = p_now,
               resume_count = o.resume_count + case when p_build is not null and o.parked_by = 'consumer' then 0 else 1 end
         where o.parked_at is not null
           and (p_build is null or o.parked_build <> p_build)
           and (p_build is not null or p_event_id is not null or p_consumer is not null)
           and (p_event_id is null or o.event_id = p_event_id)
           and (p_consumer is null or o.consumer = p_consumer)
        returning 1
    )
    select count(*)::integer from handed
$$;

-- Closes every row, or those of one consumer, and answers what each was, without the payload: after a restore from a backup, since what was under way then has gone on elsewhere; or when a
-- consumer was given up.
create function @@schema@@.owed_events_close(p_consumer varchar)
returns table (event_id varchar, consumer varchar, topic text, correlation_id text, occurred_at text)
language sql
as $$
    delete from @@schema@@.owed_events as o where p_consumer is null or o.consumer = p_consumer
    returning o.event_id, o.consumer, o.envelope ->> 'topic', o.envelope ->> 'correlationId', o.envelope ->> 'occurredAt'
$$;

-- The version of these tables and functions, and the oldest version a package may need and still run on them.
create function @@schema@@.owed_events_schema_version()
returns table (version integer, runs_from integer)
language sql
immutable
as $$
    select 1, 1
$$;

revoke all on function @@schema@@.owed_events_open(jsonb, timestamptz, timestamptz) from public;
grant execute on function @@schema@@.owed_events_open(jsonb, timestamptz, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.owed_events_take(timestamptz, timestamptz, integer) from public;
grant execute on function @@schema@@.owed_events_take(timestamptz, timestamptz, integer) to @@appRole@@;
revoke all on function @@schema@@.owed_events_read(varchar, varchar) from public;
grant execute on function @@schema@@.owed_events_read(varchar, varchar) to @@appRole@@;
revoke all on function @@schema@@.owed_events_wait(varchar, varchar, integer, integer, integer, timestamptz) from public;
grant execute on function @@schema@@.owed_events_wait(varchar, varchar, integer, integer, integer, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.owed_events_end(varchar, varchar) from public;
grant execute on function @@schema@@.owed_events_end(varchar, varchar) to @@appRole@@;
revoke all on function @@schema@@.owed_events_park(varchar, varchar, varchar, varchar, text, varchar, integer, integer, timestamptz) from public;
grant execute on function @@schema@@.owed_events_park(varchar, varchar, varchar, varchar, text, varchar, integer, integer, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.owed_events_untold(timestamptz, timestamptz, integer) from public;
grant execute on function @@schema@@.owed_events_untold(timestamptz, timestamptz, integer) to @@appRole@@;
revoke all on function @@schema@@.owed_events_told(varchar, varchar, timestamptz) from public;
grant execute on function @@schema@@.owed_events_told(varchar, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.owed_events_parked() from public;
grant execute on function @@schema@@.owed_events_parked() to @@appRole@@;
revoke all on function @@schema@@.owed_events_state() from public;
grant execute on function @@schema@@.owed_events_state() to @@appRole@@;
revoke all on function @@schema@@.owed_events_hand_back(varchar, varchar, varchar, timestamptz) from public;
grant execute on function @@schema@@.owed_events_hand_back(varchar, varchar, varchar, timestamptz) to @@appRole@@;
revoke all on function @@schema@@.owed_events_close(varchar) from public;
grant execute on function @@schema@@.owed_events_close(varchar) to @@appRole@@;
revoke all on function @@schema@@.owed_events_schema_version() from public;
grant execute on function @@schema@@.owed_events_schema_version() to @@appRole@@;
