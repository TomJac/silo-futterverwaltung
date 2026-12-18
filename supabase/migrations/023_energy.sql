-- Energie: Flüssiggas-Lieferungen, Gas-Füllstände und Stromzählerstände
alter table farms add column if not exists energy jsonb not null default '[]'::jsonb;
