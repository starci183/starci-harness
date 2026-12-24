-- jobs-held-until: forward-only, for an app whose jobs table predates the function (contexts/code/be/jobs.md BE-JOBS-1).
-- When a delivery that got no claim may come again. A row means the job is not over: another worker holds it and may have died
-- with it, or that worker failed between the refused claim and this question. No row means the job is done or parked.
create function @@schema@@.job_held_until(p_job_key varchar)
returns table (lease_expires_at timestamptz)
language sql
stable
as $$
    select coalesce(j.lease_expires_at, j.updated_at) from @@schema@@.jobs as j where j.job_key = p_job_key and j.status in ('running', 'failed')
$$;

revoke all on function @@schema@@.job_held_until(varchar) from public;
grant execute on function @@schema@@.job_held_until(varchar) to @@appRole@@;
