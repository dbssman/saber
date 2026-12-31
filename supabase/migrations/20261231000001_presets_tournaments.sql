-- Saber — user-created presets & tournaments (feature-expansion schema).
--
-- Applied with `supabase db push` after the initial migration. Never edit an
-- applied migration; add a new timestamped file instead.
--
-- Scope (cloud sync for registered users; the browser app currently stores the
-- same shapes locally in localStorage `saber.v1` so every player can use custom
-- presets and tournaments immediately):
--   * public.user_presets  — 8-prompt custom recipes validated by
--                            public/logic.js `validateCustomPreset`
--   * public.tournaments   — single quick run (days = 1) or multi-day
--                            tournament definitions validated by
--                            `validateTournament`; day n uses
--                            start_date + (n - 1) as the deterministic seed
--   * owner-only RLS: a player can read/write only their own rows; anonymous
--     guests get no grants (local-only until they sign in).
--   * updated_at triggers reuse public.set_updated_at() from the init migration.

-- ---------------------------------------------------------------------------
-- public.user_presets — custom preset recipes owned by one auth user.
-- `config` mirrors the client preset shape: { counts|pattern, modes } where
-- pattern is an array of 8 mix kinds (mc, multi, numeric, mag, sizing, rarity).
-- `slug` mirrors the client `custom-<slug>` id and is unique per user.
-- ---------------------------------------------------------------------------
create table if not exists public.user_presets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  slug text not null check (char_length(slug) between 1 and 48),
  name_en text not null check (char_length(name_en) between 1 and 48),
  name_es text not null check (char_length(name_es) between 1 and 48),
  categories text[] not null default array['*']::text[]
    check (cardinality(categories) between 1 and 13),
  config jsonb not null
    check (jsonb_typeof(config) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_presets_user_slug_key unique (user_id, slug)
);

comment on table public.user_presets is
  'Custom 8-prompt game presets created by registered players (categories + question-type mix).';
comment on column public.user_presets.slug is
  'Client-compatible custom preset id slug (without the custom- prefix).';
comment on column public.user_presets.categories is
  'Category filter: ["*"] for general, or 1-13 ids from the category registry.';
comment on column public.user_presets.config is
  'Preset recipe JSON: counts/pattern (8 mix kinds) and optional modes list.';

create index if not exists user_presets_user_id_idx
  on public.user_presets (user_id);
create index if not exists user_presets_created_at_idx
  on public.user_presets (created_at desc);

drop trigger if exists user_presets_set_updated_at on public.user_presets;
create trigger user_presets_set_updated_at
  before update on public.user_presets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- public.tournaments — single quick run or multi-day tournament definitions.
-- `preset_id` references a built-in preset id (general, geo-classic, ...) or a
-- user_presets.slug for custom presets; validation stays in application logic
-- so built-ins and custom recipes share one field.
-- ---------------------------------------------------------------------------
create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name_en text not null check (char_length(name_en) between 1 and 48),
  name_es text not null check (char_length(name_es) between 1 and 48),
  preset_id text not null check (char_length(preset_id) between 1 and 48),
  category text not null default 'all' check (char_length(category) between 1 and 24),
  days integer not null check (days between 1 and 14),
  start_date date,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.tournaments is
  'Custom tournaments spanning 1 (quick run) to 14 days using a built-in or custom preset.';
comment on column public.tournaments.preset_id is
  'Built-in preset id or custom preset slug; resolved client-side.';
comment on column public.tournaments.category is
  'Category override (all or a category id); combined with preset categories.';
comment on column public.tournaments.start_date is
  'Optional first day (YYYY-MM-DD); tournament day n seeds from start_date + (n - 1).';
comment on column public.tournaments.config is
  'Extension point (e.g. per-day overrides, scoring options); empty object today.';

create index if not exists tournaments_user_id_idx
  on public.tournaments (user_id);
create index if not exists tournaments_created_at_idx
  on public.tournaments (created_at desc);

drop trigger if exists tournaments_set_updated_at on public.tournaments;
create trigger tournaments_set_updated_at
  before update on public.tournaments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Grants + Row Level Security: owner-only CRUD for signed-in players.
-- Anonymous guests have no privileges on these tables; their presets and
-- tournaments stay in localStorage until they choose to sign in.
-- ---------------------------------------------------------------------------
revoke all on table public.user_presets from anon, authenticated;
revoke all on table public.tournaments from anon, authenticated;
grant select, insert, update, delete on table public.user_presets to authenticated;
grant select, insert, update, delete on table public.tournaments to authenticated;

alter table public.user_presets enable row level security;
alter table public.tournaments enable row level security;

drop policy if exists "user_presets: select own" on public.user_presets;
create policy "user_presets: select own"
  on public.user_presets
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_presets: insert own" on public.user_presets;
create policy "user_presets: insert own"
  on public.user_presets
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_presets: update own" on public.user_presets;
create policy "user_presets: update own"
  on public.user_presets
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_presets: delete own" on public.user_presets;
create policy "user_presets: delete own"
  on public.user_presets
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "tournaments: select own" on public.tournaments;
create policy "tournaments: select own"
  on public.tournaments
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "tournaments: insert own" on public.tournaments;
create policy "tournaments: insert own"
  on public.tournaments
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "tournaments: update own" on public.tournaments;
create policy "tournaments: update own"
  on public.tournaments
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "tournaments: delete own" on public.tournaments;
create policy "tournaments: delete own"
  on public.tournaments
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
