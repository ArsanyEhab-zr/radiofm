-- ============================================================================
-- راديو المنجلية الأرثوذكسية - مخطط Supabase الإنتاجي
-- One-Click Idempotent SQL Script (PostgreSQL 15+ / Supabase)
-- 24/7 Cairo-Time Scheduled Prayer Radio + Admin Filler Tracks + Optional Live
-- Zero-Cost Architecture: بدون استهلاك مساحة Supabase لملفات الصوت
-- ============================================================================

create extension if not exists pgcrypto;

-- 1) جدول مشرفي غرفة الإذاعة (للتحقق الآمن عبر RLS)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

drop policy if exists "Admins can view own admin record" on public.admin_users;
create policy "Admins can view own admin record"
  on public.admin_users
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2) جدول حالة البث المباشر الاستثنائي (صف وحيد id = 1)
create table if not exists public.radio_state (
  id integer primary key default 1 check (id = 1),
  is_live boolean not null default false,
  live_title text not null default 'بث مباشر — راديو المنجلية الأرثوذكسية',
  live_stream_url text not null default '',
  station_name text not null default 'راديو المنجلية الأرثوذكسية',
  station_subtitle text not null default '',
  logo_url text not null default '/logo-cutout.png',
  updated_at timestamptz not null default now()
);

alter table public.radio_state
  add column if not exists live_title text not null default 'بث مباشر — راديو المنجلية الأرثوذكسية';

alter table public.radio_state enable row level security;

drop policy if exists "Public can read radio state" on public.radio_state;
create policy "Public can read radio state"
  on public.radio_state
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Church admins can update radio state" on public.radio_state;
create policy "Church admins can update radio state"
  on public.radio_state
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

drop policy if exists "Church admins can insert radio state" on public.radio_state;
create policy "Church admins can insert radio state"
  on public.radio_state
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

-- 3) جدول مواعيد الصلوات اليومية (بتوقيت مصر Africa/Cairo مع التتابع التلقائي لنفس الساعة)
create table if not exists public.daily_schedule (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  start_time text not null check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  sequence_order integer not null default 1 check (sequence_order >= 1),
  audio_url text not null,
  github_asset_id bigint,
  duration_seconds integer not null default 1800 check (duration_seconds > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.daily_schedule
  add column if not exists github_asset_id bigint;

create index if not exists idx_daily_schedule_active_time_seq
  on public.daily_schedule (is_active, start_time, sequence_order);

alter table public.daily_schedule enable row level security;

drop policy if exists "Public can read daily schedule" on public.daily_schedule;
create policy "Public can read daily schedule"
  on public.daily_schedule
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Church admins can insert daily schedule" on public.daily_schedule;
create policy "Church admins can insert daily schedule"
  on public.daily_schedule
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Church admins can update daily schedule" on public.daily_schedule;
create policy "Church admins can update daily schedule"
  on public.daily_schedule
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

drop policy if exists "Church admins can delete daily schedule" on public.daily_schedule;
create policy "Church admins can delete daily schedule"
  on public.daily_schedule
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

-- 4) جدول ملفات أوقات الفراغ بين الصلوات (تشتغل تلقائياً في حلقة مستمرة بين المواعيد)
create table if not exists public.filler_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  audio_url text not null,
  github_asset_id bigint,
  duration_seconds integer not null default 180 check (duration_seconds > 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.filler_tracks
  add column if not exists github_asset_id bigint;

create index if not exists idx_filler_tracks_active_order
  on public.filler_tracks (is_active, sort_order, created_at);

alter table public.filler_tracks enable row level security;

drop policy if exists "Public can read filler tracks" on public.filler_tracks;
create policy "Public can read filler tracks"
  on public.filler_tracks
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Church admins can insert filler tracks" on public.filler_tracks;
create policy "Church admins can insert filler tracks"
  on public.filler_tracks
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Church admins can update filler tracks" on public.filler_tracks;
create policy "Church admins can update filler tracks"
  on public.filler_tracks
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

drop policy if exists "Church admins can delete filler tracks" on public.filler_tracks;
create policy "Church admins can delete filler tracks"
  on public.filler_tracks
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

-- 5) صلاحيات Data API الصريحة
grant usage on schema public to anon, authenticated;
grant select on public.radio_state, public.daily_schedule, public.filler_tracks to anon, authenticated;
grant select on public.admin_users to authenticated;
grant insert, update on public.radio_state to authenticated;
grant insert, update, delete on public.daily_schedule, public.filler_tracks to authenticated;

-- 6) تحديث updated_at تلقائياً عند تعديل حالة البث
create or replace function public.touch_radio_state_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_radio_state_updated_at on public.radio_state;
create trigger trg_radio_state_updated_at
  before update on public.radio_state
  for each row
  execute function public.touch_radio_state_updated_at();

-- 7) البيانات المبدئية الرسمية (١١ موعد صلاة يومي بتوقيت مصر — وجدول أوقات الفراغ يبدأ فارغاً)
insert into public.radio_state (
  id,
  is_live,
  live_title,
  live_stream_url,
  station_name,
  station_subtitle,
  logo_url
)
values (
  1,
  false,
  'بث مباشر — راديو المنجلية الأرثوذكسية',
  '',
  'راديو المنجلية الأرثوذكسية',
  '',
  '/logo-cutout.png'
)
on conflict (id) do nothing;

insert into public.daily_schedule (title, start_time, sequence_order, audio_url, github_asset_id, duration_seconds, is_active)
select * from (
  values
    ('صلاة نصف الليل - الخدمة الأولى', '00:00', 1, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/01-midnight-service-1.mp3', 777452945::bigint, 1439, true),
    ('صلاة نصف الليل - الخدمة الثانية', '00:00', 2, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/02-midnight-service-2.mp3', 777454196::bigint, 1353, true),
    ('صلاة نصف الليل - الخدمة الثالثة', '00:00', 3, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/03-midnight-service-3.mp3', 777455360::bigint, 1720, true),
    ('تسبحة نصف الليل', '00:00', 4, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/04-midnight-tasbeha.mp3', 777468633::bigint, 3252, true),
    ('صلاة باكر', '06:00', 1, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/05-baker-prayer.mp3', 777471956::bigint, 4391, true),
    ('القداس الإلهي', '06:00', 2, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/06-divine-liturgy.mp3', 777476104::bigint, 5224, true),
    ('صلاة الساعة الثالثة', '09:00', 1, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/07-third-hour.mp3', 777481458::bigint, 3143, true),
    ('صلاة الساعة السادسة', '12:00', 1, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/08-sixth-hour.mp3', 777484233::bigint, 2976, true),
    ('صلاة الساعة التاسعة', '15:00', 1, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/09-ninth-hour.mp3', 777486882::bigint, 2790, true),
    ('صلاة الغروب', '17:00', 1, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/10-sunset-prayer.mp3', 777489320::bigint, 1991, true),
    ('صلاة النوم', '17:00', 2, 'https://github.com/mrbotrs30-alt/marbotrs-radio-audio/releases/download/audio-v1/11-compline-prayer.mp3', 777490754::bigint, 2735, true)
) as seed_schedule(title, start_time, sequence_order, audio_url, github_asset_id, duration_seconds, is_active)
where not exists (select 1 from public.daily_schedule limit 1);

-- جدول public.filler_tracks يبدأ فارغاً بالكامل ليضيف المشرف ملفاته الصوتية من تطبيق الإدارة.

-- 8) حاويات Supabase Storage المباشرة للصوتيات (تسابيح ما بين الصلوات + جدول الصلوات)
insert into storage.buckets (id, name, public)
values
  ('filler-tracks', 'filler-tracks', true),
  ('cairo-prayers', 'cairo-prayers', true)
on conflict (id) do update
set public = true;

drop policy if exists "Public can read church audio objects" on storage.objects;
create policy "Public can read church audio objects"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id in ('filler-tracks', 'cairo-prayers'));

drop policy if exists "Church admins can upload audio objects" on storage.objects;
create policy "Church admins can upload audio objects"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id in ('filler-tracks', 'cairo-prayers')
    and exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Church admins can update audio objects" on storage.objects;
create policy "Church admins can update audio objects"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id in ('filler-tracks', 'cairo-prayers')
    and exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  )
  with check (
    bucket_id in ('filler-tracks', 'cairo-prayers')
    and exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

drop policy if exists "Church admins can delete audio objects" on storage.objects;
create policy "Church admins can delete audio objects"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id in ('filler-tracks', 'cairo-prayers')
    and exists (
      select 1
      from public.admin_users a
      where a.user_id = (select auth.uid())
    )
  );

-- 9) تفعيل Supabase Realtime على الجداول لإعلام تطبيق المستمع فوراً عند رفع أي ملف
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'filler_tracks'
  ) then
    alter publication supabase_realtime add table public.filler_tracks;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'daily_schedule'
  ) then
    alter publication supabase_realtime add table public.daily_schedule;
  end if;
end
$$;

-- ============================================================================
-- خطوة تفعيل مشرف غرفة الإذاعة (تنفذ مرة واحدة بعد إنشاء حساب المشرف في Auth):
-- insert into public.admin_users (user_id, email)
-- select id, email from auth.users where email = 'admin@church.org'
-- on conflict (user_id) do nothing;
-- ============================================================================
