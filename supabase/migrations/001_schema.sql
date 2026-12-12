-- Silo-Futterverwaltung: Schema, Zugriffsregeln (RLS), Betrieb anlegen/beitreten.
create extension if not exists pgcrypto;

create table farms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8)),
  created_at timestamptz not null default now()
);

create table farm_members (
  farm_id uuid not null references farms on delete cascade,
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  display_name text not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (farm_id, user_id)
);

create table silos (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  name text not null,
  sort_index int not null default 0,
  capacity_kg numeric not null default 0,
  reorder_threshold_kg numeric not null default 0,
  lead_time_days int not null default 2,
  feed_type text
);

create table deliveries (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  silo_id uuid not null references silos on delete cascade,
  delivered_at timestamptz not null,
  feed_type text not null default '',
  amount_kg numeric not null check (amount_kg > 0),
  supplier text,
  note_number text,
  scan_path text,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table mixes (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  mixed_at timestamptz not null,
  components jsonb not null default '[]',   -- [{silo_id, kg}]
  additives jsonb not null default '[]',    -- [{name, amount, unit, batch}]
  feed_alt_kg numeric not null default 0,
  feed_neu_kg numeric not null default 0,
  note text,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table stock_corrections (
  id uuid primary key default gen_random_uuid(),
  farm_id uuid not null references farms on delete cascade,
  silo_id uuid not null references silos on delete cascade,
  measured_at timestamptz not null default now(),
  measured_kg numeric not null,
  note text,
  created_by text not null default ''
);

create table push_subscriptions (
  endpoint text primary key,
  farm_id uuid not null references farms on delete cascade,
  user_id uuid not null default auth.uid(),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index on deliveries (farm_id, delivered_at);
create index on mixes (farm_id, mixed_at);

-- Zugriff nur für Mitglieder des jeweiligen Betriebs
create function is_member(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from farm_members where farm_id = f and user_id = auth.uid())
$$;

alter table farms enable row level security;
alter table farm_members enable row level security;
alter table silos enable row level security;
alter table deliveries enable row level security;
alter table mixes enable row level security;
alter table stock_corrections enable row level security;
alter table push_subscriptions enable row level security;

create policy "farm lesen" on farms for select using (is_member(id));
create policy "farm umbenennen" on farms for update using (is_member(id));
create policy "mitglieder lesen" on farm_members for select using (is_member(farm_id));
create policy "eigenen namen ändern" on farm_members for update using (user_id = auth.uid());
create policy "owner entfernt mitglieder" on farm_members for delete using (
  exists (select 1 from farm_members m where m.farm_id = farm_members.farm_id and m.user_id = auth.uid() and m.role = 'owner'));

create policy "silos" on silos for all using (is_member(farm_id)) with check (is_member(farm_id));
create policy "lieferungen" on deliveries for all using (is_member(farm_id)) with check (is_member(farm_id));
create policy "mischungen" on mixes for all using (is_member(farm_id)) with check (is_member(farm_id));
create policy "inventur" on stock_corrections for all using (is_member(farm_id)) with check (is_member(farm_id));
create policy "push" on push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(farm_id));

-- Betrieb anlegen (mit den beiden Silos des Betriebs) und als Eigentümer eintragen
create function create_farm(farm_name text, member_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare f uuid;
begin
  insert into farms (name) values (farm_name) returning id into f;
  insert into farm_members (farm_id, user_id, display_name, role) values (f, auth.uid(), member_name, 'owner');
  insert into silos (farm_id, name, sort_index, capacity_kg, reorder_threshold_kg, lead_time_days) values
    (f, 'Außensilo', 1, 30000, 7500, 2),
    (f, 'Innensilo', 2, 3500, 875, 2);
  return f;
end $$;

-- Mit Einladungscode einem Betrieb beitreten
create function join_farm(code text, member_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare f uuid;
begin
  select id into f from farms where invite_code = upper(trim(code));
  if f is null then raise exception 'Einladungscode ungültig'; end if;
  insert into farm_members (farm_id, user_id, display_name) values (f, auth.uid(), member_name)
    on conflict (farm_id, user_id) do update set display_name = excluded.display_name;
  return f;
end $$;

revoke execute on function create_farm, join_farm from anon;

-- Live-Aktualisierung auf allen Geräten
alter publication supabase_realtime add table silos, deliveries, mixes, stock_corrections;

-- Speicher für gescannte Lieferscheine: Pfad beginnt mit der farm_id
insert into storage.buckets (id, name, public) values ('delivery-notes', 'delivery-notes', false)
  on conflict do nothing;
create policy "lieferscheine lesen" on storage.objects for select
  using (bucket_id = 'delivery-notes' and is_member(((storage.foldername(name))[1])::uuid));
create policy "lieferscheine hochladen" on storage.objects for insert
  with check (bucket_id = 'delivery-notes' and is_member(((storage.foldername(name))[1])::uuid));
create policy "lieferscheine löschen" on storage.objects for delete
  using (bucket_id = 'delivery-notes' and is_member(((storage.foldername(name))[1])::uuid));
