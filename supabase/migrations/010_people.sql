-- Benutzer am gemeinsamen Gerät (Auswahl auf dem Sperrbildschirm) und Sperrzeit
alter table farms add column people jsonb not null default '[]'::jsonb;
alter table farms add column lock_minutes int not null default 30;
