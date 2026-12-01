-- Farbaek schema v110: audited corrections to surveyed points (stage 345, ADR 0347).
--
-- A surveyed point is never changed: its row in survey_points keeps the value as imported, and the file it came from stays in
-- survey_sources. A correction (a mistyped coordinate, a wrong target height, a wrong code) is a new row here, beside it: the values the
-- point has from now on, the values it had just before, why, who and when. "Back to the field value" is a correction too. Rows are only
-- ever added, through app_survey_correct_point, which checks the person's role again and audits each one. Members read them.

create table public.survey_point_corrections (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.survey_projects (id) on delete cascade,
  org_id      uuid not null references public.organizations (id) on delete cascade,
  point_row   uuid not null references public.survey_points (id) on delete cascade,
  -- The point's values from now on, with the same limits as survey_points.
  e           numeric not null check (abs(e) < 100000000),
  n           numeric not null check (abs(n) < 100000000),
  z           numeric check (z is null or abs(z) < 100000),
  code        text check (code is null or (char_length(code) <= 64 and code !~ '[[:cntrl:]]')),
  -- Its values just before: the field values, or the last correction's.
  was_e       numeric not null check (abs(was_e) < 100000000),
  was_n       numeric not null check (abs(was_n) < 100000000),
  was_z       numeric check (was_z is null or abs(was_z) < 100000),
  was_code    text check (was_code is null or (char_length(was_code) <= 64 and was_code !~ '[[:cntrl:]]')),
  -- Back to the field values, as imported.
  restores    boolean not null default false,
  reason      text not null check (char_length(btrim(reason)) between 3 and 300 and reason !~ '[[:cntrl:]]'),
  corrected_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index survey_point_corrections_project_idx on public.survey_point_corrections (project_id, created_at);
create index survey_point_corrections_point_idx on public.survey_point_corrections (point_row, created_at);

alter table public.survey_point_corrections enable row level security;
revoke all on public.survey_point_corrections from public, anon, authenticated, service_role;
grant select on public.survey_point_corrections to authenticated, service_role;
create policy "members read survey point corrections" on public.survey_point_corrections for select to authenticated using ((select private.is_member(org_id)));

-- Corrects one surveyed point of a project, or puts it back to its field values (p_restore). Refuses a correction that changes nothing,
-- and a restore of a point that has none. Returns the correction's id.
create function public.app_survey_correct_point(p_org uuid, p_actor uuid, p_project uuid, p_point uuid, p_e numeric, p_n numeric, p_z numeric, p_code text, p_reason text, p_restore boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.survey_points%rowtype;
  v_last public.survey_point_corrections%rowtype;
  v_e numeric;
  v_n numeric;
  v_z numeric;
  v_code text;
  v_was_e numeric;
  v_was_n numeric;
  v_was_z numeric;
  v_was_code text;
  v_id uuid;
begin
  perform private.require_contributor(p_org, p_actor);
  perform private.survey_project_open(p_org, p_project);
  perform pg_advisory_xact_lock(hashtextextended('survey_points:' || p_project::text, 0));
  select * into v_row from public.survey_points sp where sp.id = p_point and sp.project_id = p_project and sp.org_id = p_org;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 300 or p_reason ~ '[[:cntrl:]]' then
    raise exception 'INVALID_REQUEST' using errcode = '22023';
  end if;
  if (select count(*) from public.survey_point_corrections c where c.project_id = p_project) >= 500 then
    raise exception 'QUOTA_EXCEEDED' using errcode = 'P0001';
  end if;
  -- The point's values now: its last correction's, else the field values.
  select * into v_last from public.survey_point_corrections c where c.point_row = p_point order by c.created_at desc, c.id desc limit 1;
  if found then
    v_was_e := v_last.e; v_was_n := v_last.n; v_was_z := v_last.z; v_was_code := v_last.code;
  else
    v_was_e := v_row.e; v_was_n := v_row.n; v_was_z := v_row.z; v_was_code := v_row.code;
  end if;
  if coalesce(p_restore, false) then
    v_e := v_row.e; v_n := v_row.n; v_z := v_row.z; v_code := v_row.code;
  else
    if p_e is null or p_n is null then
      raise exception 'INVALID_REQUEST' using errcode = '22023';
    end if;
    v_e := p_e; v_n := p_n; v_z := p_z; v_code := nullif(btrim(coalesce(p_code, '')), '');
  end if;
  if v_e = v_was_e and v_n = v_was_n and v_z is not distinct from v_was_z and v_code is not distinct from v_was_code then
    raise exception 'NO_CHANGE' using errcode = 'P0001';
  end if;
  -- Its time is taken now, under the lock, so corrections are in the order they were made.
  insert into public.survey_point_corrections (project_id, org_id, point_row, e, n, z, code, was_e, was_n, was_z, was_code, restores, reason, corrected_by, created_at)
  values (p_project, p_org, p_point, v_e, v_n, v_z, v_code, v_was_e, v_was_n, v_was_z, v_was_code, coalesce(p_restore, false), btrim(p_reason), p_actor, clock_timestamp())
  returning id into v_id;
  update public.survey_projects p set updated_at = now() where p.id = p_project;
  insert into public.audit_events (org_id, actor_id, action, target, metadata)
  values (p_org, p_actor, 'survey.point_corrected', p_project::text,
    jsonb_build_object('point', v_row.point_id, 'correction', v_id, 'restores', coalesce(p_restore, false), 'reason', btrim(p_reason),
      'from', jsonb_build_object('e', v_was_e, 'n', v_was_n, 'z', v_was_z, 'code', v_was_code),
      'to', jsonb_build_object('e', v_e, 'n', v_n, 'z', v_z, 'code', v_code)));
  return v_id;
end;
$$;

revoke all on function public.app_survey_correct_point(uuid, uuid, uuid, uuid, numeric, numeric, numeric, text, text, boolean) from public, anon, authenticated;
grant execute on function public.app_survey_correct_point(uuid, uuid, uuid, uuid, numeric, numeric, numeric, text, text, boolean) to service_role;
