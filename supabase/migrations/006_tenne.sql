-- Tenne (Restferkel): Fütterung, Umstallungen, Verlust-Größenklasse
alter table mixes add column feed_tenne_kg numeric not null default 0;

alter table animal_events drop constraint animal_events_stable_check;
alter table animal_events add constraint animal_events_stable_check check (stable in ('alt', 'neu', 'tenne'));
alter table animal_events drop constraint animal_events_kind_check;
alter table animal_events add constraint animal_events_kind_check check (kind in ('verkauf', 'verlust', 'umstallung'));
alter table animal_events add column to_stable text check (to_stable in ('alt', 'neu', 'tenne'));
alter table animal_events add column size_class text check (size_class in ('gross', 'mittel', 'klein'));

-- Silo-Nummer, wie sie auf dem Lieferschein steht (Außensilo 3, Innensilo 2)
alter table silos add column note_silo_no int;
update silos set note_silo_no = 3 where name = 'Außensilo' and note_silo_no is null;
update silos set note_silo_no = 2 where name = 'Innensilo' and note_silo_no is null;

create or replace function create_farm(farm_name text, member_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare f uuid;
begin
  insert into farms (name) values (farm_name) returning id into f;
  insert into farm_members (farm_id, user_id, display_name, role) values (f, auth.uid(), member_name, 'owner');
  insert into silos (farm_id, name, sort_index, capacity_kg, reorder_threshold_kg, lead_time_days, note_silo_no) values
    (f, 'Außensilo', 1, 30000, 7500, 2, 3),
    (f, 'Innensilo', 2, 3500, 875, 2, 2);
  return f;
end $$;
