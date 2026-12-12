-- Ferkelbestand: Herkunft je Durchgang, Verkäufe und Verluste
alter table batches add column supplier text;

create table animal_events (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  stable text not null check (stable in ('alt', 'neu')),
  event_date date not null,
  kind text not null check (kind in ('verkauf', 'verlust')),
  count int not null check (count > 0),
  weight_kg numeric,      -- Gesamtgewicht beim Verkauf
  partner text,           -- Abnehmer
  note text,              -- z. B. Verlustursache
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index on animal_events (farm_id, event_date);
alter table animal_events enable row level security;
create policy "tierbewegungen" on animal_events for all using (is_member(farm_id)) with check (is_member(farm_id));
alter publication supabase_realtime add table animal_events;
