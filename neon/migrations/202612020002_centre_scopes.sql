-- 20261202: per-centre scopes (Bukit Batok / Nanyang) and the Total view.
--
-- Until now ESGHub held one set of figures under the single scope
-- 'community_care' (all of it Bukit Batok). The app now has a centre
-- switch — Bukit Batok / Nanyang / Total — where each centre's figures
-- live under its own scope ('bukit_batok', 'nanyang') and the Total view
-- adds the two together in code. This migration makes that possible:
--
--   1. The scope CHECK constraints on metric_values and
--      narrative_records hardcoded 'community_care'. They are widened to
--      the three scopes while the data moves, then tightened to the two
--      centre scopes, so 'community_care' can never be written again.
--   2. The existing rows (all Bukit Batok) move from 'community_care'
--      to 'bukit_batok'. Nothing is deleted; the move is recorded by the
--      audit trigger as updates, and change_audit history itself is not
--      touched.
--   3. The CSV import RPC import_metric_values hardcoded
--      'community_care'. It is replaced by a four-argument version that
--      takes the centre scope from the app and rejects anything else.
--      The old three-argument function is dropped on purpose: keeping it
--      would leave a live path that writes to the retired legacy scope.
--
-- Two side effects to know about, both expected:
--   - The validate triggers stamp updated_at on every row they touch, so
--     the moved rows get the migration time as updated_at. Any import
--     preview open during the deploy would report "a saved entry
--     changed" and need a fresh preview; nobody can be mid-import while
--     a deploy runs.
--   - The stored catalog definitions (migration 002) still carry
--     "scope":"community_care" inside their JSON. The validate triggers
--     never read that field (they check depends/rule/type only), and the
--     app reads the catalog from its bundle, so the stored copies are
--     inert and are left alone.
--
-- DO NOT run this against a database that still runs app code from
-- before the centre switch: the old app writes through the old
-- three-argument import function, which this migration drops. Deploy
-- the app and the migration together. Run the migration as the database
-- owner (neondb_owner): ALTER TABLE needs table ownership, and the app
-- role 'authenticated' does not own the tables.

begin;

-- 1. Widen the scope checks so the new scopes can be written.
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.metric_values'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%scope%'
  loop
    execute format('alter table public.metric_values drop constraint %I', constraint_name);
  end loop;
  for constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.narrative_records'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%scope%'
  loop
    execute format('alter table public.narrative_records drop constraint %I', constraint_name);
  end loop;
end $$;
alter table public.metric_values
  add constraint metric_values_scope_check check (scope in ('community_care','bukit_batok','nanyang'));
alter table public.narrative_records
  add constraint narrative_records_scope_check check (scope in ('community_care','bukit_batok','nanyang'));

-- 2. Move the existing figures under the Bukit Batok scope.
update public.metric_values set scope = 'bukit_batok' where scope = 'community_care';
update public.narrative_records set scope = 'bukit_batok' where scope = 'community_care';

-- 3. Retire the legacy scope.
alter table public.metric_values drop constraint metric_values_scope_check;
alter table public.metric_values
  add constraint metric_values_scope_check check (scope in ('bukit_batok','nanyang'));
alter table public.narrative_records drop constraint narrative_records_scope_check;
alter table public.narrative_records
  add constraint narrative_records_scope_check check (scope in ('bukit_batok','nanyang'));

-- 4. The import RPC takes the centre scope from the app.
drop function if exists public.import_metric_values(integer,integer,jsonb);
create function public.import_metric_values(report_year integer, version integer, centre_scope text, entries jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  entry record;
  affected integer;
  saved integer := 0;
begin
  if not esghub_private.can_access(true) then
    raise exception 'Editor permission required' using errcode = '42501';
  end if;
  if centre_scope not in ('bukit_batok','nanyang') then
    raise exception 'Unknown centre scope' using errcode = '22023';
  end if;
  if entries is null or jsonb_typeof(entries) <> 'array' then
    raise exception 'Expected an array of import entries' using errcode = '22023';
  end if;
  if jsonb_array_length(entries) not between 1 and 1000 then
    raise exception 'Import must contain 1 to 1000 entries' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(entries) as x(metric_id text, period integer)
    group by x.metric_id, x.period having count(*) > 1) then
    raise exception 'Duplicate metric and period in import' using errcode = '22023';
  end if;

  for entry in
    select * from jsonb_to_recordset(entries) as x(metric_id text, period integer, value numeric,
      source text, remarks text, expected_updated_at timestamptz)
    order by metric_id, period
  loop
    if entry.value is null then
      raise exception 'Import values must be filled' using errcode = '22023';
    end if;
    if entry.expected_updated_at is null then
      insert into public.metric_values(year,catalog_version,scope,metric_id,period,value,source,remarks)
      values (report_year,version,centre_scope,entry.metric_id,entry.period,entry.value,entry.source,entry.remarks)
      on conflict (year,scope,metric_id,period) do nothing;
    else
      update public.metric_values set value=entry.value,source=entry.source,remarks=entry.remarks
      where year=report_year and catalog_version=version and scope=centre_scope
        and metric_id=entry.metric_id and period=entry.period and updated_at=entry.expected_updated_at;
    end if;
    get diagnostics affected = row_count;
    if affected <> 1 then
      raise exception 'A saved entry changed after preview' using errcode = '40001';
    end if;
    saved := saved + affected;
  end loop;
  return saved;
end;
$$;

revoke all on function public.import_metric_values(integer,integer,text,jsonb) from public,anonymous,authenticated;
grant execute on function public.import_metric_values(integer,integer,text,jsonb) to authenticated;

commit;
