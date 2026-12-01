begin;

create function public.import_metric_values(report_year integer, version integer, entries jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  entry record;
  affected integer;
  saved integer := 0;
begin
  if not esghub_private.can_access(true) then
    raise exception 'Editor permission required' using errcode = '42501';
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
      values (report_year,version,'community_care',entry.metric_id,entry.period,entry.value,entry.source,entry.remarks)
      on conflict (year,scope,metric_id,period) do nothing;
    else
      update public.metric_values set value=entry.value,source=entry.source,remarks=entry.remarks
      where year=report_year and catalog_version=version and scope='community_care'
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

revoke all on function public.import_metric_values(integer,integer,jsonb) from public,anonymous,authenticated;
grant execute on function public.import_metric_values(integer,integer,jsonb) to authenticated;

commit;
