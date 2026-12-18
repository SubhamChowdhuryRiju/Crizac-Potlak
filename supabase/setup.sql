-- Crizac Potluck: run this once in the Supabase SQL Editor.
-- It removes the old progress table (all old data) and creates the new tables.

drop table if exists public.progress;
drop table if exists public.dishes;
drop table if exists public.members;

create table public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  username text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table public.dishes (
  member_id uuid primary key references public.members(id) on delete cascade,
  food_name text not null,
  quantity text not null,
  image text not null,            -- the photo, stored as a small JPEG data URL
  edit_count integer not null default 1,  -- 1 = locked, 0 = organiser allowed one change
  progress integer not null default 0,    -- cooking progress: 0, 25, 50, 75 or 100
  change_requested boolean not null default false, -- waiting for the organiser to allow a change
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Lock the tables to the public anon key. The API uses the service role key, which bypasses RLS.
alter table public.members enable row level security;
alter table public.dishes enable row level security;

-- Tell the Supabase API to pick up the new tables right away.
notify pgrst, 'reload schema';
