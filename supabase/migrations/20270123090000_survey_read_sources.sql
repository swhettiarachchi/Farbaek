-- Farbaek schema v113: the scans an old plan or deed was read from (stage 360, ADR 0367). One addition, nothing taken away.
--
-- When Claude reads an earlier plan or a deed into a new plan (ADR 0202, ADR 0352), each detail it fills now says where it was read:
-- which scan, which page, which part of the page. So that the surveyor can look at that page again when they check the detail, the
-- scans that were read (photos as the browser shrank them, scanned PDFs as they are) are kept with the project. Bytes are base64 in
-- Postgres, like the sketch photos (v103): up to 3 MB a scan, 12 scans and 30 MB a project. A scan is kept once, by the SHA-256 of
-- its bytes, which is what the plan's record of the read names.
-- Members read them through row-level security; only the server writes, through app_survey_keep_sources, which checks each scan's
-- SHA-256 against its bytes. A contributor can remove a project's kept scans (app_survey_forget_sources): a deed is somebody's
-- personal paper. They go with the project or the workspace when either is deleted.

create table public.survey_read_sources (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  project_id  uuid not null references public.survey_projects (id) on delete cascade,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_name   text not null check (char_length(file_name) between 1 and 200),
  mime        text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes  integer not null check (size_bytes between 1 and 3000000),
  content     text not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  constraint survey_read_sources_once unique (project_id, sha256)
);

alter table public.survey_read_sources enable row level security;
revoke all on public.survey_read_sources from public, anon, authenticated, service_role;
grant select on public.survey_read_sources to authenticated, service_role;
create policy "members read survey read sources" on public.survey_read_sources for select to authenticated using ((select private.is_member(org_id)));

-- One read's scans, kept in one step: [{ "name": "...", "mime": "application/pdf", "sha256": "...", "content": "<base64>" }].
-- Returns how many of them the project now keeps, counting any it already kept.
create function public.app_survey_keep_sources(p_org uuid, p_actor uuid, p_project uuid, p_sources jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source jsonb;
  v_bytes bytea;
  v_new_bytes bigint := 0;
  v_new integer := 0;
  v_kept integer := 0;
begin
  perform private.require_contributor(p_org, p_actor);
  perform private.survey_project_open(p_org, p_project);
  if p_sources is null or jsonb_typeof(p_sources) <> 'array' or jsonb_array_length(p_sources) not between 1 and 6 then
    raise exception 'INVALID_REQUEST' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('survey_read_sources:' || p_project::text, 0));
  for v_source in select * from jsonb_array_elements(p_sources) loop
    v_bytes := decode(v_source ->> 'content', 'base64');
    if v_bytes is null or octet_length(v_bytes) not between 1 and 3000000
       or (v_source ->> 'mime') not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
       or char_length(btrim(coalesce(v_source ->> 'name', ''))) < 1
       or encode(sha256(v_bytes), 'hex') is distinct from (v_source ->> 'sha256') then
      raise exception 'INVALID_REQUEST' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.survey_read_sources s where s.project_id = p_project and s.sha256 = (v_source ->> 'sha256')) then
      v_new := v_new + 1;
      v_new_bytes := v_new_bytes + octet_length(v_bytes);
    end if;
  end loop;
  -- Nothing is kept unless all of it fits: a read's scans stay together.
  if (select count(*) from public.survey_read_sources s where s.project_id = p_project) + v_new > 12
     or (select coalesce(sum(s.size_bytes), 0) from public.survey_read_sources s where s.project_id = p_project) + v_new_bytes > 31457280 then
    raise exception 'QUOTA_EXCEEDED' using errcode = 'P0001';
  end if;
  for v_source in select * from jsonb_array_elements(p_sources) loop
    v_bytes := decode(v_source ->> 'content', 'base64');
    insert into public.survey_read_sources (org_id, project_id, sha256, file_name, mime, size_bytes, content, created_by)
    values (p_org, p_project, v_source ->> 'sha256', left(btrim(v_source ->> 'name'), 200), v_source ->> 'mime', octet_length(v_bytes), v_source ->> 'content', p_actor)
    on conflict (project_id, sha256) do nothing;
    v_kept := v_kept + 1;
  end loop;
  if v_new > 0 then
    insert into public.audit_events (org_id, actor_id, action, target, metadata)
    values (p_org, p_actor, 'survey.read_sources_kept', p_project::text, jsonb_build_object('scans', v_new, 'bytes', v_new_bytes));
  end if;
  return v_kept;
end;
$$;

revoke all on function public.app_survey_keep_sources(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.app_survey_keep_sources(uuid, uuid, uuid, jsonb) to service_role;

-- Every kept scan of one project, removed. Returns how many there were. What the plan read from them stays, with the words it read.
create function public.app_survey_forget_sources(p_org uuid, p_actor uuid, p_project uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gone integer := 0;
begin
  perform private.require_contributor(p_org, p_actor);
  perform private.survey_project_open(p_org, p_project);
  perform pg_advisory_xact_lock(hashtextextended('survey_read_sources:' || p_project::text, 0));
  with gone as (delete from public.survey_read_sources s where s.project_id = p_project returning 1)
  select count(*) into v_gone from gone;
  if v_gone > 0 then
    insert into public.audit_events (org_id, actor_id, action, target, metadata)
    values (p_org, p_actor, 'survey.read_sources_removed', p_project::text, jsonb_build_object('scans', v_gone));
  end if;
  return v_gone;
end;
$$;

revoke all on function public.app_survey_forget_sources(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.app_survey_forget_sources(uuid, uuid, uuid) to service_role;
