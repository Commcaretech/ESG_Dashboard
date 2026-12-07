begin;

-- Financial year (HQ decision 7 Dec 2026): the reporting year runs
-- 1 April-31 March, not 1 January-31 December. FY2026 is
-- 1 Apr 2026-31 Mar 2027; periods 1-12 are Apr, May, Jun, Jul, Aug,
-- Sep, Oct, Nov, Dec, Jan, Feb, Mar. Period 12 is March, so the
-- year-end snapshot (active volunteers, eco points) is now a March
-- snapshot, and the snapshot rule is renamed 'december' -> 'year_end'.
--
-- What moves, what is deleted, what stays:
--   * Monthly rows for year 2026, periods 1-3 (Jan-Mar 2026) move to
--     year 2025, periods 10-12 - they belong to FY2025.
--   * Monthly rows for year 2026, periods 4-12 (Apr-Dec 2026) shift
--     to periods 1-9 - they are FY2026 months 1-9.
--   * December-snapshot rows (active_volunteers + the 10
--     volunteer_age_X_male/female metrics, period 12) are DELETED, not
--     shifted: a December snapshot is not a March snapshot. They are
--     re-pulled in March 2027.
--   * Annual people/outreach rows (period 0) are DELETED: they count
--     distinct people for Jan-Dec 2026, which matches neither
--     financial year, and the member-level files were shredded after
--     banding so they cannot be split. They are re-pulled from fresh
--     CaritaHub exports per financial year.
--   * narrative_records are untouched: they sit in year 2026 and most
--     of their content is Apr-Nov 2026 (FY2026). Their sources name
--     their ranges explicitly.

-- 1. FY2025 reporting year (catalogue version 1, as for 2026).
--    reporting_years only allowed 2026 and later; widen the range first.
alter table public.reporting_years drop constraint if exists reporting_years_year_check;
alter table public.reporting_years add constraint reporting_years_year_check check (year between 2025 and 9999);
insert into public.reporting_years values (2025,1) on conflict do nothing;

-- 2. Definitions for the two year-end-snapshot metrics, generated from
--    src/catalog.json so the database definitions stay identical to the
--    catalogue (rule 'december' -> 'year_end').
update public.metric_definitions set definition = $catalog${"id":"eco_points","section":"Community Care","group":"Eco-Mission and Eco-Point","label":"Number of collection / Eco points","unit":"Number","rule":"year_end","source":"Eco-Mission / Eco-Point records","note":"","cells":["E49","F49","G49","H49","I49","J49","K49","L49","M49","N49","O49","P49"],"output":"C49","reference":"D49","type":"count","scope":"community_care"}$catalog$ where metric_id = 'eco_points';
update public.metric_definitions set definition = $catalog${"id":"active_volunteers","section":"Volunteers","group":"Annual summary","label":"Total active volunteers","unit":"Number","rule":"year_end","source":"Volunteer records","note":"Non-Tzu Chi volunteers or volunteers not captured in VMS only.","cells":["E9","F9","G9","H9","I9","J9","K9","L9","M9","N9","O9","P9"],"output":"C9","reference":"D9","type":"count","scope":"community_care"}$catalog$ where metric_id = 'active_volunteers';

-- 3. Move Jan-Mar 2026 (periods 1-3) to FY2025 (periods 10-12).
--    INSERT first, then DELETE the originals. Year 2025 has no values
--    yet, so the insert cannot collide with an existing primary key.
insert into public.metric_values (year, catalog_version, scope, metric_id, period, value, source, remarks, updated_at, updated_by)
  select 2025, catalog_version, scope, metric_id, period + 9, value, source, remarks, updated_at, updated_by
  from public.metric_values where year = 2026 and period between 1 and 3;
delete from public.metric_values where year = 2026 and period between 1 and 3;

-- 4. Delete the December snapshots for year 2026 (both scopes).
--    Done BEFORE the shift below, while they are still at period 12.
--    A December snapshot shifted to period 9 would mislabel December
--    data as the year-end figure. eco_points is blank: nothing to do.
delete from public.metric_values
  where year = 2026 and period = 12 and metric_id in ('active_volunteers','volunteer_age_0_male','volunteer_age_0_female','volunteer_age_1_male','volunteer_age_1_female','volunteer_age_2_male','volunteer_age_2_female','volunteer_age_3_male','volunteer_age_3_female','volunteer_age_4_male','volunteer_age_4_female');

-- 5. Shift Apr-Dec 2026 (periods 4-12) to periods 1-9.
--    A single UPDATE ... SET period = period - 3 collides: a period-12
--    row moves onto period 9 while the old period-9 row is still there
--    (the primary key is not deferrable, so the intermediate clash
--    aborts the statement). Shifting out to a scratch range is not an
--    option either: the period check (0-12) rejects it. So shift one
--    period at a time, lowest source first: each target is empty when
--    it is written (periods 1-3 were deleted in step 3, and each later
--    target was vacated by an earlier step in this sequence).
update public.metric_values set period = 1 where year = 2026 and period = 4;
update public.metric_values set period = 2 where year = 2026 and period = 5;
update public.metric_values set period = 3 where year = 2026 and period = 6;
update public.metric_values set period = 4 where year = 2026 and period = 7;
update public.metric_values set period = 5 where year = 2026 and period = 8;
update public.metric_values set period = 6 where year = 2026 and period = 9;
update public.metric_values set period = 7 where year = 2026 and period = 10;
update public.metric_values set period = 8 where year = 2026 and period = 11;
update public.metric_values set period = 9 where year = 2026 and period = 12;

-- 6. Delete the annual people/outreach rows for year 2026 (both
--    scopes). They count distinct people for Jan-Dec 2026, which
--    matches neither FY2025 nor FY2026, and they cannot be split.
delete from public.metric_values
  where year = 2026 and period = 0 and metric_id in ('outreach','outreach_male','outreach_female','outreach_age_0','outreach_age_1','outreach_age_2','outreach_age_3','outreach_age_4','beneficiary_people','beneficiary_people_male','beneficiary_people_female','beneficiary_people_age_0','beneficiary_people_age_1','beneficiary_people_age_2','beneficiary_people_age_3','beneficiary_people_age_4');

commit;

-- Verification (run after the migration):
--   select year, scope, period, count(*) from public.metric_values group by year, scope, period order by year, scope, period;
--   select * from public.reporting_years order by year;  -- expect 2025 and 2026
--   select metric_id, definition->>'rule' from public.metric_definitions where metric_id in ('eco_points','active_volunteers');  -- expect year_end
--   select count(*) from public.metric_values where year = 2026 and period = 0 and metric_id in ('outreach','outreach_male','outreach_female','outreach_age_0','outreach_age_1','outreach_age_2','outreach_age_3','outreach_age_4','beneficiary_people','beneficiary_people_male','beneficiary_people_female','beneficiary_people_age_0','beneficiary_people_age_1','beneficiary_people_age_2','beneficiary_people_age_3','beneficiary_people_age_4');  -- expect 0
--   select count(*) from public.metric_values where year = 2026 and period = 12 and metric_id in ('active_volunteers','volunteer_age_0_male','volunteer_age_0_female','volunteer_age_1_male','volunteer_age_1_female','volunteer_age_2_male','volunteer_age_2_female','volunteer_age_3_male','volunteer_age_3_female','volunteer_age_4_male','volunteer_age_4_female');  -- expect 0
