-- Gülle: Füllstände, Umpumpen und Ausbringung
alter table farms add column if not exists manure jsonb not null default '[]'::jsonb;
