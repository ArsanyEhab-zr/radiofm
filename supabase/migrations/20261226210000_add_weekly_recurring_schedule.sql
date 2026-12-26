-- ============================================================================
-- راديو المنجلية الأرثوذكسية — 7-Day Recurring Weekly Schedule (Saturday–Friday)
-- Applied to Supabase project `gbizgbaolizgmaiichwq`
-- Zero changes to Listener app (`daily_schedule`, `filler_tracks`, `radio_state`
-- remain 100% backwards-compatible).
--
-- Standard Day Mapping (matches Postgres EXTRACT(DOW) & JS Date.getDay()):
--   0 = Sunday (الأحد)
--   1 = Monday (الإثنين)
--   2 = Tuesday (الثلاثاء)
--   3 = Wednesday (الأربعاء)
--   4 = Thursday (الخميس)
--   5 = Friday (الجمعة)
--   6 = Saturday (السبت)
-- ============================================================================

-- 1) Create weekly_schedule mirroring daily_schedule + day_of_week (0..6)
create table if not exists public.weekly_schedule (
  id uuid primary key default gen_random_uuid(),
  day_of_week smallint not null check (day_of_week between 0 and 6),
  title text not null,
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  sequence_order integer not null default 1 check (sequence_order >= 1),
  audio_url text not null,
  github_asset_id bigint,
  duration_seconds integer not null default 1800 check (duration_seconds > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_weekly_schedule_dow_time_seq
  on public.weekly_schedule (day_of_week, start_time, sequence_order);

create index if not exists idx_weekly_schedule_audio_url
  on public.weekly_schedule (audio_url);

alter table public.weekly_schedule enable row level security;

drop policy if exists "Public can read weekly schedule" on public.weekly_schedule;
create policy "Public can read weekly schedule"
  on public.weekly_schedule
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Church admins can insert weekly schedule" on public.weekly_schedule;
create policy "Church admins can insert weekly schedule"
  on public.weekly_schedule
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Church admins can update weekly schedule" on public.weekly_schedule;
create policy "Church admins can update weekly schedule"
  on public.weekly_schedule
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Church admins can delete weekly schedule" on public.weekly_schedule;
create policy "Church admins can delete weekly schedule"
  on public.weekly_schedule
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

grant select on public.weekly_schedule to anon, authenticated;
grant insert, update, delete on public.weekly_schedule to authenticated;

-- 2) Zero-downtime initial seed: copy existing live daily_schedule rows into all 7 days (0..6)
insert into public.weekly_schedule (
  day_of_week,
  title,
  start_time,
  sequence_order,
  audio_url,
  github_asset_id,
  duration_seconds,
  is_active,
  created_at
)
select
  d.dow::smallint,
  s.title,
  s.start_time,
  s.sequence_order,
  s.audio_url,
  s.github_asset_id,
  s.duration_seconds,
  s.is_active,
  s.created_at
from generate_series(0, 6) as d(dow)
cross join public.daily_schedule as s
where not exists (select 1 from public.weekly_schedule limit 1);

-- 3) Dedicated isolated sync metadata table (zero impact on radio_state payload)
create table if not exists public.radio_schedule_sync_meta (
  id integer primary key default 1 check (id = 1),
  last_synced_cairo_date date,
  last_synced_dow smallint check (last_synced_dow is null or last_synced_dow between 0 and 6),
  synced_at timestamptz
);

alter table public.radio_schedule_sync_meta enable row level security;

drop policy if exists "Church admins can read schedule sync meta" on public.radio_schedule_sync_meta;
create policy "Church admins can read schedule sync meta"
  on public.radio_schedule_sync_meta
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

grant select on public.radio_schedule_sync_meta to authenticated;

insert into public.radio_schedule_sync_meta (id)
values (1)
on conflict (id) do nothing;

-- 4) Transactional RPC: sync today's Cairo day from weekly_schedule -> daily_schedule
create or replace function public.sync_today_schedule_from_weekly(
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_jwt_role text;
  v_cairo_now timestamp;
  v_cairo_date date;
  v_cairo_dow smallint;
  v_last_synced_date date;
  v_old_ids uuid[];
  v_row_count integer := 0;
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

  perform pg_advisory_xact_lock(948271635);

  v_cairo_now := now() at time zone 'Africa/Cairo';
  v_cairo_date := v_cairo_now::date;
  v_cairo_dow := extract(dow from v_cairo_now)::smallint;

  insert into public.radio_schedule_sync_meta (id)
  values (1)
  on conflict (id) do nothing;

  select last_synced_cairo_date
  into v_last_synced_date
  from public.radio_schedule_sync_meta
  where id = 1
  for update;

  if not coalesce(p_force, false) and v_last_synced_date = v_cairo_date then
    return jsonb_build_object(
      'synced', false,
      'skipped', true,
      'cairo_date', v_cairo_date,
      'day_of_week', v_cairo_dow
    );
  end if;

  select array_agg(id)
  into v_old_ids
  from public.daily_schedule;

  if v_old_ids is not null then
    delete from public.daily_schedule
    where id = any(v_old_ids);
  end if;

  insert into public.daily_schedule (
    id,
    title,
    start_time,
    sequence_order,
    audio_url,
    github_asset_id,
    duration_seconds,
    is_active,
    created_at
  )
  select
    gen_random_uuid(),
    w.title,
    w.start_time,
    w.sequence_order,
    w.audio_url,
    w.github_asset_id,
    w.duration_seconds,
    w.is_active,
    w.created_at
  from public.weekly_schedule w
  where w.day_of_week = v_cairo_dow
  order by w.start_time asc, w.sequence_order asc, w.created_at asc;

  get diagnostics v_row_count = row_count;

  update public.radio_schedule_sync_meta
  set
    last_synced_cairo_date = v_cairo_date,
    last_synced_dow = v_cairo_dow,
    synced_at = now()
  where id = 1;

  update public.radio_state
  set updated_at = now()
  where id = 1;

  return jsonb_build_object(
    'synced', true,
    'skipped', false,
    'cairo_date', v_cairo_date,
    'day_of_week', v_cairo_dow,
    'row_count', v_row_count,
    'synced_at', now()
  );
end;
$$;

revoke execute on function public.sync_today_schedule_from_weekly(boolean) from public, anon;
grant execute on function public.sync_today_schedule_from_weekly(boolean) to authenticated, service_role, postgres;

-- 5) Atomic RPC: copy one day's weekly_schedule rows to one or more target days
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

-- 6) Enable pg_cron and schedule DST-safe hourly Cairo midnight switch ('1 * * * *')
create extension if not exists pg_cron;

do $$
declare
  v_existing_job_id bigint;
begin
  select jobid
  into v_existing_job_id
  from cron.job
  where jobname = 'cairo-midnight-weekly-schedule-sync';

  if v_existing_job_id is not null then
    perform cron.unschedule(v_existing_job_id);
  end if;

  perform cron.schedule(
    'cairo-midnight-weekly-schedule-sync',
    '1 * * * *',
    'SELECT public.sync_today_schedule_from_weekly(false);'
  );
end;
$$;
