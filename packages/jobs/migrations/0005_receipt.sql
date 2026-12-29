-- @starci/jobs, schema version 5: the first accepted answer of an act stands.
-- Copy after 0004_nobody.sql. Older callers can still settle but cannot present a token.
-- Drain old workers before relying on claim fencing, even for intents that are still open.

-- Lock the job before the effect, in the same order as a retry. A completed job can still
-- record a follow-up under its final token. An act outside a processor has no token.
-- Only the in-transaction settlement omits the round. An existing intent is always required.
create or replace function @@schema@@.job_effect_keep(p_key varchar, p_round integer, p_result jsonb, p_sealed text, p_now timestamptz, p_token bigint)
returns table (key varchar)
language plpgsql
as $$
declare
    v_row @@schema@@.job_effects%rowtype;
begin
    if p_now is null then return; end if;
    if p_token is not null then
        perform 1 from @@schema@@.jobs as j
         where j.id = case when split_part(p_key, ':', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(p_key, ':', 1)::uuid end
           and j.fencing_token = p_token and j.status in ('running', 'done')
           for share;
        if not found then return; end if;
    end if;

    select e.* into v_row from @@schema@@.job_effects as e
     where e.key = p_key and (p_round is null or e.round = p_round) and e.said_by is null
       for update;
    if not found then return; end if;
    if v_row.settled_at is null then
        update @@schema@@.job_effects as e set settled_at = p_now, result = p_result, result_sealed = p_sealed where e.key = p_key;
    elsif v_row.result is distinct from p_result or v_row.result_sealed is distinct from p_sealed then
        return;
    end if;
    -- A matching acknowledgement, including the one after settleIn, is a read only.
    return query select v_row.key;
end;
$$;

revoke all on function @@schema@@.job_effect_keep(varchar, integer, jsonb, text, timestamptz, bigint) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_keep(varchar, integer, jsonb, text, timestamptz, bigint) to @@appRole@@;

-- Keep the signatures for older processes. They too must leave an existing receipt alone.
create or replace function @@schema@@.job_effect_keep(p_key varchar, p_round integer, p_result jsonb, p_sealed text, p_now timestamptz)
returns table (key varchar)
language sql
as $$
    select k.key from @@schema@@.job_effect_keep(p_key, p_round, p_result, p_sealed, p_now, null) as k
$$;

create or replace function @@schema@@.job_effect_settle(p_key varchar, p_result jsonb, p_sealed text, p_now timestamptz)
returns void
language plpgsql
as $$
begin
    perform 1 from @@schema@@.job_effect_keep(p_key, null, p_result, p_sealed, p_now, null);
end;
$$;

-- A new owner may already be waiting for a person. That read does not increase tries,
-- so the old first-try check alone cannot protect the pending intent from a late refusal.
create or replace function @@schema@@.job_effect_undo(p_key varchar, p_round integer, p_token bigint)
returns void
language plpgsql
as $$
begin
    if p_token is not null then
        perform 1 from @@schema@@.jobs as j
         where j.id = case when split_part(p_key, ':', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(p_key, ':', 1)::uuid end
           and j.fencing_token = p_token and j.status in ('running', 'done')
           for share;
        if not found then return; end if;
    end if;
    perform @@schema@@.job_effect_undo(p_key, p_round);
end;
$$;

revoke all on function @@schema@@.job_effect_undo(varchar, integer, bigint) from public, anon, authenticated;
grant execute on function @@schema@@.job_effect_undo(varchar, integer, bigint) to @@appRole@@;

create or replace function @@schema@@.jobs_schema_version()
returns table (version integer, runs_from integer)
language sql
immutable
as $$
    select 5, 1
$$;
