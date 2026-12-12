-- Mischplan (Vorlagen M1, M2 …) pro Betrieb und Planschritt je Mischung.
-- Leer = App nutzt den hinterlegten Futterplan Ferkel.
alter table farms add column mix_plan jsonb;
alter table mixes add column plan_step text;

-- Einstallgewicht pro Durchgang (für Gewichts- und Verbrauchsprognose)
alter table batches add column start_weight_kg numeric;
