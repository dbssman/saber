-- Saber — initial Supabase schema (Goal 5).
--
-- Applied with `supabase db push` after the project exists (see docs/SUPABASE.md).
-- Never edit this file once it has been applied to a project; add a new
-- timestamped migration instead.
--
-- Scope:
--   * public.profiles            — one row per auth.users row (auto-created by trigger)
--   * public.question_suggestions — name-one answer suggestions from players
--   * RLS + least-privilege grants on both tables
--   * updated_at trigger for profiles
--
-- Future work (not in this migration): optional runs/feedback tables for
-- cross-device progress sync — the solo game keeps progress in localStorage.

-- ---------------------------------------------------------------------------
-- Helper: stamp updated_at on UPDATE.
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'BEFORE UPDATE trigger helper: stamps updated_at with now().';

-- ---------------------------------------------------------------------------
-- public.profiles — one profile per Supabase Auth user.
-- Created only by the handle_new_user() trigger (clients have no INSERT grant
-- and no INSERT policy). Deleted automatically when the auth.users row goes.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  locale text check (locale in ('en', 'es')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'One profile per Supabase Auth user, created by trigger on auth.users.';
comment on column public.profiles.display_name is
  'Display name from OAuth metadata (full_name / name) or the email local part.';
comment on column public.profiles.avatar_url is
  'Avatar URL from OAuth metadata (avatar_url / picture).';
comment on column public.profiles.locale is
  'Preferred UI language (en or es); NULL until the user chooses one.';

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- handle_new_user — AFTER INSERT trigger on auth.users.
-- SECURITY DEFINER so the auth server's insert (running as supabase_auth_admin)
-- can create the profile even though anon/authenticated have no INSERT rights on
-- public.profiles. search_path is pinned to '' and every object is
-- schema-qualified to prevent search_path hijacking.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_name text;
  v_avatar text;
  v_locale text;
begin
  v_name := nullif(btrim(coalesce(meta ->> 'full_name', meta ->> 'name', '')), '');
  if v_name is null and new.email is not null then
    v_name := nullif(btrim(split_part(new.email, '@', 1)), '');
  end if;

  v_avatar := nullif(btrim(coalesce(meta ->> 'avatar_url', meta ->> 'picture', '')), '');

  v_locale := nullif(btrim(coalesce(meta ->> 'locale', '')), '');
  if v_locale is not null and v_locale not in ('en', 'es') then
    v_locale := null;
  end if;

  insert into public.profiles (id, display_name, avatar_url, locale)
  values (new.id, v_name, v_avatar, v_locale)
  on conflict (id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'AFTER INSERT trigger on auth.users: creates the matching public.profiles row from OAuth metadata.';

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- public.question_suggestions — "this answer should count" notes submitted
-- from the play screen via POST /api/suggestions (server-side proxy). Anonymous
-- guests store user_id NULL; signed-in players store their auth.uid().
-- ---------------------------------------------------------------------------
create table if not exists public.question_suggestions (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  prompt_id text not null check (char_length(prompt_id) between 1 and 40),
  suggestion text not null check (char_length(suggestion) between 1 and 200),
  lang text not null check (lang in ('en', 'es')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

comment on table public.question_suggestions is
  'Player-submitted alternative answers for name-one prompts, moderated out-of-band.';
comment on column public.question_suggestions.user_id is
  'Auth user who submitted the suggestion; NULL for guests (and after user deletion).';
comment on column public.question_suggestions.status is
  'Moderation state, pending by default; clients cannot change it.';

create index if not exists question_suggestions_user_id_idx
  on public.question_suggestions (user_id);
create index if not exists question_suggestions_created_at_idx
  on public.question_suggestions (created_at desc);
create index if not exists question_suggestions_status_idx
  on public.question_suggestions (status);

-- ---------------------------------------------------------------------------
-- Grants + Row Level Security.
--
-- New Supabase cloud projects no longer auto-expose new public tables to the
-- Data API roles, so the exact table privileges are granted explicitly below.
-- RLS is enabled on both tables as the second layer; anything without a policy
-- is denied for anon/authenticated even if a privilege exists.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

-- profiles: a signed-in user may read and update only their own row.
--   * SELECT own  — used by the account UI / future profile sync.
--   * UPDATE own  — display_name, avatar_url, locale (with check keeps id/row
--                   ownership pinned to auth.uid()).
--   * No INSERT policy or grant: rows are created exclusively by
--     public.handle_new_user() (SECURITY DEFINER).
--   * No DELETE policy or grant: rows cascade from auth.users deletion.
revoke all on table public.profiles from anon, authenticated;
grant select, update on table public.profiles to authenticated;

alter table public.profiles enable row level security;

drop policy if exists "profiles: select own" on public.profiles;
create policy "profiles: select own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- question_suggestions: public write-only intake + own-row reads.
--   * INSERT anon + authenticated — guests must leave user_id NULL; signed-in
--     users may only attach their own auth.uid() (never someone else's).
--   * SELECT authenticated own — players can review their own submissions
--     (user_id = auth.uid()); guests cannot read anything.
--   * No UPDATE/DELETE grant or policy: moderation (status changes) happens
--     with the service role / dashboard, never from the client.
revoke all on table public.question_suggestions from anon, authenticated;
grant insert on table public.question_suggestions to anon, authenticated;
grant select on table public.question_suggestions to authenticated;
grant usage, select on sequence public.question_suggestions_id_seq to anon, authenticated;

alter table public.question_suggestions enable row level security;

drop policy if exists "question_suggestions: insert public" on public.question_suggestions;
create policy "question_suggestions: insert public"
  on public.question_suggestions
  for insert
  to anon, authenticated
  with check ((user_id is null) or (user_id = (select auth.uid())));

drop policy if exists "question_suggestions: select own" on public.question_suggestions;
create policy "question_suggestions: select own"
  on public.question_suggestions
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Trigger functions are not RPC endpoints: only the trigger machinery calls
-- handle_new_user(). Revoking EXECUTE from PUBLIC and the Data API roles keeps
-- it out of /rpc without affecting the auth.users trigger.
revoke all on function public.handle_new_user() from public, anon, authenticated;
