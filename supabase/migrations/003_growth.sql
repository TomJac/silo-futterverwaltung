-- Wachstumsbasierte Prognose: Durchgänge pro Stall und Futterkurve pro Betrieb
alter table farms add column growth jsonb not null default
  '{"curve":[0.2,0.35,0.5,0.65,0.8,0.95,1.1,1.2],"duration_days":53,"cycle_days":56}';

create table batches (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  stable text not null check (stable in ('alt', 'neu')),
  start_date date not null,
  animal_count int not null check (animal_count > 0),
  note text
);
create index on batches (farm_id, start_date);
alter table batches enable row level security;
create policy "durchgänge" on batches for all using (is_member(farm_id)) with check (is_member(farm_id));
alter publication supabase_realtime add table batches;
