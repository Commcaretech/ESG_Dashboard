-- 20261202: validate triggers must be SECURITY DEFINER.
--
-- Root cause (found live 2026-12-02): validate_metric / validate_narrative
-- call auth.user_id() to stamp updated_by. They were created as SECURITY
-- INVOKER, so they ran as role "authenticated", which has no USAGE on the
-- Neon-managed "auth" schema — every save failed with
-- "permission denied for schema auth" (42501). Granting USAGE on the auth
-- schema to "authenticated" is not possible (Neon reports "No privileges
-- were granted"). Making the triggers SECURITY DEFINER runs them as the
-- function owner (neondb_owner), which does have USAGE on the auth schema.
-- This change was already applied live to the production database on
-- 2026-12-02; this migration records it so a fresh database or a re-run
-- of migration 001 does not reintroduce the bug. Re-applying it is a
-- no-op (CREATE OR REPLACE with the same body).
--
-- The editor gate is also kept live: inside a definer function
-- current_user is the owner, so the old check
-- "current_user = 'authenticated'" could never fire. session_user is the
-- real connected role ("authenticated" for app requests, neondb_owner for
-- direct SQL), so the check below behaves exactly as migration 001
-- intended — app writes by non-editors are still rejected with
-- "Editor permission required", and direct owner writes still bypass it.
-- Editor-only writes remain gated in any case by the RLS
-- editor_insert / editor_update policies (can_access(true)).

create or replace function esghub_private.validate_metric() returns trigger
language plpgsql security definer set search_path = '' as $$
declare spec jsonb;
begin
  if session_user = 'authenticated' and not esghub_private.can_access(true) then
    raise exception 'Editor permission required' using errcode = '42501';
  end if;
  select definition into strict spec from public.metric_definitions
    where catalog_version=new.catalog_version and metric_id=new.metric_id;
  if jsonb_typeof(spec->'depends') = 'array' or (spec->>'rule' = 'annual') <> (new.period=0)
    or (spec->>'type' = 'count' and new.value <> trunc(new.value))
    or (spec->>'type' = 'flag' and new.value not in (0,1)) then
    raise exception 'Value, period or metric is invalid' using errcode = '23514';
  end if;
  new.updated_by := auth.user_id();
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create or replace function esghub_private.validate_narrative() returns trigger
language plpgsql security definer set search_path = '' as $$
declare spec jsonb; item jsonb; idx integer := 0; field_type text; raw text;
begin
  if session_user = 'authenticated' and not esghub_private.can_access(true) then
    raise exception 'Editor permission required' using errcode = '42501';
  end if;
  select definition into strict spec from public.narrative_definitions
    where catalog_version=new.catalog_version and record_type=new.record_type;
  if jsonb_typeof(new.fields) <> 'array' or new.slot > (spec->>'limit')::integer then
    raise exception 'Invalid reporting record' using errcode = '23514';
  end if;
  if jsonb_array_length(new.fields) <> jsonb_array_length(spec->'fields') then
    raise exception 'Invalid reporting fields' using errcode = '23514';
  end if;
  for item in select value from jsonb_array_elements(new.fields) loop
    field_type := spec->'types'->>idx;
    if item <> 'null'::jsonb and (spec->'fixed_context'->(new.slot::text)->>(idx::text)) is not null then
      raise exception 'Fixed workbook field' using errcode = '23514';
    end if;
    idx := idx+1;
    if item = 'null'::jsonb then continue; end if;
    raw := item #>> '{}';
    if jsonb_typeof(item) <> 'string' or length(raw) > 5000
      or (field_type = 'count' and raw !~ '^[0-9]+$')
      or (field_type = 'decimal' and raw !~ '^[0-9]+(\.[0-9]+)?$')
      or (field_type = 'date' and raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
      raise exception 'Invalid field value' using errcode = '23514';
    end if;
    if field_type = 'date' then perform raw::date; end if;
  end loop;
  new.updated_by := auth.user_id();
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
