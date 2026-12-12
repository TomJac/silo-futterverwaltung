-- Fördern vom Mischer in die Fütterung: Zeitpunkt der Förderung (null + keine Mengen = liegt noch im Mischer)
alter table mixes add column conveyed_at timestamptz;
-- Fassungsvermögen der Fütterungssilos je Stall (kg)
alter table farms add column feed_silos jsonb not null default '{"alt": 4000, "neu": 4000}'::jsonb;
