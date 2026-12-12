-- Bestandstagebuch: Notizen pro Stall
create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  stable text not null check (stable in ('alt', 'neu', 'tenne')),
  entry_date date not null,
  category text,
  text text not null,
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index on journal_entries (farm_id, entry_date);
alter table journal_entries enable row level security;
create policy "tagebuch" on journal_entries for all using (is_member(farm_id)) with check (is_member(farm_id));
alter publication supabase_realtime add table journal_entries;
