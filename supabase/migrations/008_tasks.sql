-- Aufgaben / TODO-Liste (z. B. Reparaturen)
create table tasks (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  title text not null,
  details text,
  area text,                 -- Ort/Bereich: Alter Stall, Neuer Stall, Tenne, Silos, Mischer, Allgemein
  priority text not null default 'normal' check (priority in ('hoch', 'normal', 'niedrig')),
  due_date date,
  assignee text,
  done boolean not null default false,
  done_by text,
  done_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index on tasks (farm_id, done);
alter table tasks enable row level security;
create policy "aufgaben" on tasks for all using (is_member(farm_id)) with check (is_member(farm_id));
alter publication supabase_realtime add table tasks;
