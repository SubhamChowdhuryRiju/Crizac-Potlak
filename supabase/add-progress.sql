-- Run this once if you already ran setup.sql before the progress bar was added.
alter table public.dishes add column if not exists progress integer not null default 0;
notify pgrst, 'reload schema';
