-- Run this once if you already ran setup.sql before change approvals were added.
alter table public.dishes add column if not exists progress integer not null default 0;
alter table public.dishes add column if not exists change_requested boolean not null default false;
alter table public.dishes alter column edit_count set default 1;
-- Lock every existing dish: from now on people ask the organiser before changing.
update public.dishes set edit_count = 1;
notify pgrst, 'reload schema';
