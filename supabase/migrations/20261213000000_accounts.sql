-- 알약 찾기: 계정 프로필과 기기 간 백업.
-- Supabase 대시보드 > SQL Editor에 붙여 넣어 실행하거나, Supabase CLI로 `supabase db push`.

-- 가입 정보: 닉네임과 약관·개인정보·건강정보(민감정보) 동의 시각
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 20),
  reminder_opt_in boolean not null default false,
  terms_version text not null,
  agreed_terms_at timestamptz not null,
  agreed_privacy_at timestamptz not null,
  agreed_health_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- 기기 간 백업: 앱 저장소 키 하나가 한 줄 (cabinet.v1 = 내 약통, reminders.v1 = 복약 알림)
create table if not exists public.user_data (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (key in ('cabinet.v1', 'reminders.v1')),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- 본인 것만 읽고 쓴다. 계정을 지우면 위의 on delete cascade로 함께 지워진다.
alter table public.profiles enable row level security;
alter table public.user_data enable row level security;

drop policy if exists "본인 프로필 읽기" on public.profiles;
drop policy if exists "본인 프로필 만들기" on public.profiles;
drop policy if exists "본인 프로필 고치기" on public.profiles;
create policy "본인 프로필 읽기" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "본인 프로필 만들기" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "본인 프로필 고치기" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "본인 백업 읽기" on public.user_data;
drop policy if exists "본인 백업 만들기" on public.user_data;
drop policy if exists "본인 백업 고치기" on public.user_data;
create policy "본인 백업 읽기" on public.user_data for select to authenticated using ((select auth.uid()) = user_id);
create policy "본인 백업 만들기" on public.user_data for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "본인 백업 고치기" on public.user_data for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 동의 기록은 앱에서 바꾸지 못하게 닉네임·알림 동의만 고칠 수 있다.
revoke update on public.profiles from authenticated;
grant update (nickname, reminder_opt_in) on public.profiles to authenticated;
