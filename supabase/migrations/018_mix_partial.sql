-- Teilentnahme aus dem Mischer: Rest als eigene Zeile ohne Silo-Entnahme
alter table mixes add column carry_kg numeric;
alter table mixes add column parent_id uuid references mixes(id) on delete cascade;
