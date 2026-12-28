-- ============================================================================
-- راديو المنجلية الأرثوذكسية — Pin/Lock Schedule Items & Atomic Auto-Distribution
-- Applied to Supabase project `gbizgbaolizgmaiichwq`
-- Admin-side ONLY (`public.weekly_schedule`).
-- ZERO changes to `public.daily_schedule` or Listener app.
-- ============================================================================

-- 1) Ensure `is_pinned` exists on `public.weekly_schedule` only
alter table public.weekly_schedule
  add column if not exists is_pinned boolean not null default false;

-- 2) Update `copy_weekly_schedule_day` so copying a day preserves `is_pinned`
create or replace function public.copy_weekly_schedule_day(
  p_source_dow smallint,
  p_target_dows smallint[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jwt_role text;
  v_valid_targets smallint[];
  v_cairo_dow smallint;
  v_old_ids uuid[];
  v_replaced_assets jsonb := '[]'::jsonb;
  v_copied_rows integer := 0;
  v_synced_today boolean := false;
begin
  v_jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '')
  );

  if v_jwt_role = '' or v_jwt_role = 'service_role' then
    null;
  elsif v_jwt_role = 'authenticated' then
    if not exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    ) then
      raise exception 'Forbidden: caller is not an authorized church radio admin' using errcode = '42501';
    end if;
  else
    raise exception 'Forbidden: unauthorized role' using errcode = '42501';
  end if;

  if p_source_dow is null or p_source_dow < 0 or p_source_dow > 6 then
    raise exception 'Invalid source day_of_week: %', p_source_dow using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct d order by d), '{}'::smallint[])
  into v_valid_targets
  from unnest(coalesce(p_target_dows, '{}'::smallint[])) as t(d)
  where d between 0 and 6
    and d <> p_source_dow;

  if cardinality(v_valid_targets) = 0 then
    return jsonb_build_object(
      'copied_days', '[]'::jsonb,
      'copied_rows', 0,
      'synced_today', false,
      'replaced_assets', '[]'::jsonb
    );
  end if;

  perform pg_advisory_xact_lock(948271635);

  select
    array_agg(w.id),
    coalesce(
      jsonb_agg(distinct jsonb_build_object('audio_url', w.audio_url, 'github_asset_id', w.github_asset_id)),
      '[]'::jsonb
    )
  into v_old_ids, v_replaced_assets
  from public.weekly_schedule w
  where w.day_of_week = any(v_valid_targets);

  if v_old_ids is not null then
    delete from public.weekly_schedule
    where id = any(v_old_ids);
  end if;

  insert into public.weekly_schedule (
    id,
    day_of_week,
    title,
    start_time,
    sequence_order,
    audio_url,
    github_asset_id,
    duration_seconds,
    is_active,
    is_pinned,
    created_at
  )
  select
    gen_random_uuid(),
    target.dow,
    src.title,
    src.start_time,
    src.sequence_order,
    src.audio_url,
    src.github_asset_id,
    src.duration_seconds,
    src.is_active,
    coalesce(src.is_pinned, false),
    now()
  from unnest(v_valid_targets) as target(dow)
  cross join public.weekly_schedule as src
  where src.day_of_week = p_source_dow;

  get diagnostics v_copied_rows = row_count;

  v_cairo_dow := extract(dow from (now() at time zone 'Africa/Cairo'))::smallint;
  if v_cairo_dow = any(v_valid_targets) then
    perform public.sync_today_schedule_from_weekly(true);
    v_synced_today := true;
  end if;

  return jsonb_build_object(
    'copied_days', to_jsonb(v_valid_targets),
    'copied_rows', v_copied_rows,
    'synced_today', v_synced_today,
    'replaced_assets', v_replaced_assets
  );
end;
$$;

revoke execute on function public.copy_weekly_schedule_day(smallint, smallint[]) from public, anon;
grant execute on function public.copy_weekly_schedule_day(smallint, smallint[]) to authenticated, service_role, postgres;

-- 3) Atomic batch-update RPC for auto-distributing unpinned items in a single day
create or replace function public.apply_weekly_day_times(
  p_day_of_week smallint,
  p_updates jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jwt_role text;
  v_cairo_dow smallint;
  v_updated_count integer := 0;
  v_synced_today boolean := false;
  v_invalid_count integer := 0;
begin
  v_jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    coalesce((nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'), '')
  );

  if v_jwt_role = '' or v_jwt_role = 'service_role' then
    null;
  elsif v_jwt_role = 'authenticated' then
    if not exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    ) then
      raise exception 'Forbidden: caller is not an authorized church radio admin' using errcode = '42501';
    end if;
  else
    raise exception 'Forbidden: unauthorized role' using errcode = '42501';
  end if;

  if p_day_of_week is null or p_day_of_week < 0 or p_day_of_week > 6 then
    raise exception 'Invalid day_of_week: %', p_day_of_week using errcode = '22023';
  end if;

  if p_updates is null or jsonb_typeof(p_updates) <> 'array' then
    raise exception 'p_updates must be a JSON array' using errcode = '22023';
  end if;

  if jsonb_array_length(p_updates) = 0 then
    return jsonb_build_object(
      'day_of_week', p_day_of_week,
      'updated_count', 0,
      'synced_today', false
    );
  end if;

  -- Validate every payload entry before mutating any rows
  select count(*)
  into v_invalid_count
  from jsonb_to_recordset(p_updates) as u(
    id uuid,
    start_time text,
    sequence_order integer
  )
  where u.id is null
     or u.start_time is null
     or u.start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or coalesce(u.sequence_order, 1) < 1;

  if v_invalid_count > 0 then
    raise exception 'Invalid update payload in p_updates (% invalid entries)', v_invalid_count using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(948271635);

  -- Atomically update ONLY unpinned rows belonging to `p_day_of_week`
  update public.weekly_schedule w
  set
    start_time = u.start_time,
    sequence_order = coalesce(u.sequence_order, 1)
  from (
    select
      x.id,
      x.start_time,
      coalesce(x.sequence_order, 1) as sequence_order
    from jsonb_to_recordset(p_updates) as x(
      id uuid,
      start_time text,
      sequence_order integer
    )
  ) as u
  where w.id = u.id
    and w.day_of_week = p_day_of_week
    and w.is_pinned = false;

  get diagnostics v_updated_count = row_count;

  v_cairo_dow := extract(dow from (now() at time zone 'Africa/Cairo'))::smallint;
  if v_cairo_dow = p_day_of_week and v_updated_count > 0 then
    perform public.sync_today_schedule_from_weekly(true);
    v_synced_today := true;
  end if;

  return jsonb_build_object(
    'day_of_week', p_day_of_week,
    'updated_count', v_updated_count,
    'synced_today', v_synced_today
  );
end;
$$;

revoke execute on function public.apply_weekly_day_times(smallint, jsonb) from public, anon;
grant execute on function public.apply_weekly_day_times(smallint, jsonb) to authenticated, service_role, postgres;
