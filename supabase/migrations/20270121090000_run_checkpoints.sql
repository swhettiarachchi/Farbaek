-- Farbaek schema v111: a build that carries on by itself after the server restarts (stage 357, ADR 0359). Additions, and one
-- function replaced by a longer version of itself; nothing taken away.
--
-- A build lives in the server's process, and the server restarts on every deploy. Until now a build the server stopped under
-- ended there: its work so far became a partial change to review (stage 291), and a person had to apply it and choose Keep going.
-- From here the stopping server writes down where the build stood and leaves its run live, and the server that starts next takes
-- the build up again, as the same run.
--
-- What is written down is the build's changed files with their content, the messages it had not read yet and what it had used.
-- That is a person's project, so only the server reads it: nobody signed in has a grant on this table, and it has no policy.

-- agent_runs is read on every page that shows work: a change that can't have its lock in five seconds gives up, to be run again.
set local lock_timeout = '5s';

-- How many times a run has been taken up again. Kept on the run, because its checkpoint is gone once it has been taken up.
alter table public.agent_runs add column resumes integer not null default 0 check (resumes >= 0);

create table public.agent_run_checkpoints (
  run_id      uuid primary key references public.agent_runs (id) on delete cascade,
  org_id      uuid not null references public.organizations (id) on delete cascade,
  state       jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 8388608),
  saved_at    timestamptz not null default now(),
  -- Set while a server is taking the build up, so two never do.
  lease_until timestamptz
);
create index agent_run_checkpoints_org on public.agent_run_checkpoints (org_id);

alter table public.agent_run_checkpoints enable row level security;
revoke all on public.agent_run_checkpoints from public, anon, authenticated, service_role;

-- Writes down where a live run stands. Refused for a run that has ended, and while AI work is paused or the workspace is
-- suspended: while either lasts nothing an agent made is kept (ADR 0083, ADR 0032).
create function public.app_agent_run_checkpoint_save(p_run uuid, p_state jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.agent_runs%rowtype;
begin
  select * into v_run from public.agent_runs where id = p_run for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_run.ended_at is not null then
    raise exception 'RUN_ENDED' using errcode = '22023';
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 8388608 then
    raise exception 'INVALID_REQUEST' using errcode = '22023';
  end if;
  if private.org_suspended(v_run.org_id) then
    raise exception 'WORKSPACE_SUSPENDED' using errcode = 'P0001';
  end if;
  if private.agents_paused(v_run.org_id) or private.platform_paused('ai_runs') then
    raise exception 'AGENTS_PAUSED' using errcode = 'P0001';
  end if;
  insert into public.agent_run_checkpoints as c (run_id, org_id, state)
  values (p_run, v_run.org_id, p_state)
  on conflict (run_id) do update set state = excluded.state, saved_at = now(), lease_until = null;
  -- The run is not waiting for anybody any more, and it has just reported.
  update public.agent_runs set status = 'working', updated_at = now() where id = p_run;
end;
$$;

-- Hands out the checkpoints of live runs for a server to take up, each under a lease so two servers never take the same one.
-- `held` says why a run may not carry on, when its workspace is suspended or AI work is paused: the server ends it, and keeps
-- nothing. A run that has been handed out five times without anybody settling it is ended here, so it never blocks its task for good.
create function public.app_agent_run_checkpoint_claim(p_limit integer)
returns table (
  run_id uuid, org_id uuid, task_id uuid, project_id uuid, started_by uuid, effort text, mode text, contract_version integer,
  contract_sha256 text, cap_units integer, steps integer, input_tokens bigint, output_tokens bigint, resumes integer,
  state jsonb, saved_at timestamptz, held text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v record;
begin
  -- A checkpoint whose run ended some other way has nothing left to carry on.
  delete from public.agent_run_checkpoints c
  using public.agent_runs r
  where r.id = c.run_id and r.ended_at is not null;

  for v in
    select c.run_id, c.state, c.saved_at, r.org_id, r.task_id, r.project_id, r.started_by, r.effort, r.mode, r.contract_version,
           r.contract_sha256, r.cap_units, r.steps, r.input_tokens, r.output_tokens, r.resumes
    from public.agent_run_checkpoints c
    join public.agent_runs r on r.id = c.run_id
    where r.ended_at is null and (c.lease_until is null or c.lease_until <= now())
    order by c.saved_at
    limit greatest(1, least(coalesce(p_limit, 3), 10))
    for update of c, r skip locked
  loop
    if v.resumes >= 5 then
      update public.agent_runs r
      set status = 'interrupted', ended_at = now(), updated_at = now(),
          outcome = 'Farbaek''s server restarted while this run was working, and the run couldn''t be carried on. Start a new run.'
      where r.id = v.run_id;
      insert into public.agent_run_events (run_id, org_id, kind, payload)
      values (v.run_id, v.org_id, 'note', jsonb_build_object('text', 'Interrupted: the run couldn''t be carried on after the restart.'));
      delete from public.agent_run_checkpoints c where c.run_id = v.run_id;
      continue;
    end if;
    update public.agent_run_checkpoints c set lease_until = now() + interval '15 minutes' where c.run_id = v.run_id;
    update public.agent_runs r set resumes = r.resumes + 1, updated_at = now() where r.id = v.run_id;
    run_id := v.run_id;
    org_id := v.org_id;
    task_id := v.task_id;
    project_id := v.project_id;
    started_by := v.started_by;
    effort := v.effort;
    mode := v.mode;
    contract_version := v.contract_version;
    contract_sha256 := v.contract_sha256;
    cap_units := v.cap_units;
    steps := v.steps;
    input_tokens := v.input_tokens;
    output_tokens := v.output_tokens;
    resumes := v.resumes + 1;
    state := v.state;
    saved_at := v.saved_at;
    held := case
      when private.org_suspended(v.org_id) then 'suspended'
      when private.agents_paused(v.org_id) or private.platform_paused('ai_runs') then 'pause'
      else null
    end;
    return next;
  end loop;
end;
$$;

-- The build has been taken up, or ended: its checkpoint goes.
create function public.app_agent_run_checkpoint_settle(p_run uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.agent_run_checkpoints c where c.run_id = p_run;
$$;

-- Whether a run may not work right now: its workspace suspended, or AI work paused. Asked by the server once a run it is
-- taking up is in its list of live runs. A pause pressed before that moment is seen here; one pressed after it finds the run
-- in that list and stops it. Null when nothing holds it.
create function public.app_agent_run_held(p_run uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.org_suspended(r.org_id) then 'suspended'
    when private.agents_paused(r.org_id) or private.platform_paused('ai_runs') then 'pause'
    else null
  end
  from public.agent_runs r
  where r.id = p_run;
$$;

-- As v16's, but for a run whose checkpoint is waiting to be taken up: it has stopped reporting because its server stopped,
-- and the next server carries it on. A checkpoint nobody took up in six hours was not going to be: it goes first, and its run is
-- then found like any other that stopped reporting.
create or replace function public.app_interrupt_stale_agent_runs(p_stale_before timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.agent_run_checkpoints c where c.saved_at < now() - interval '6 hours';
  with stopped as (
    update public.agent_runs r
    set status = 'interrupted', ended_at = now(), updated_at = now(),
        outcome = 'Farbaek stopped while this run was working. It won''t continue on its own: start a new run.'
    where r.status in ('starting', 'working', 'waiting') and r.updated_at < p_stale_before
      and not exists (select 1 from public.agent_run_checkpoints c where c.run_id = r.id)
    returning r.id, r.org_id
  ), noted as (
    insert into public.agent_run_events (run_id, org_id, kind, payload)
    select id, org_id, 'note', jsonb_build_object('text', 'Interrupted: the run stopped reporting.') from stopped
  )
  select count(*) into v_count from stopped;
  return v_count;
end;
$$;

revoke all on function public.app_agent_run_checkpoint_save(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.app_agent_run_checkpoint_claim(integer) from public, anon, authenticated;
revoke all on function public.app_agent_run_checkpoint_settle(uuid) from public, anon, authenticated;
revoke all on function public.app_agent_run_held(uuid) from public, anon, authenticated;
revoke all on function public.app_interrupt_stale_agent_runs(timestamptz) from public, anon, authenticated;
grant execute on function public.app_agent_run_checkpoint_save(uuid, jsonb) to service_role;
grant execute on function public.app_agent_run_checkpoint_claim(integer) to service_role;
grant execute on function public.app_agent_run_checkpoint_settle(uuid) to service_role;
grant execute on function public.app_agent_run_held(uuid) to service_role;
grant execute on function public.app_interrupt_stale_agent_runs(timestamptz) to service_role;
