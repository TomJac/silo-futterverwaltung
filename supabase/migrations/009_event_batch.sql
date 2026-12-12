-- Mehrere Gruppen pro Stall (neue Ferkel + Restferkel): Tierbewegung einem Durchgang zuordnen
alter table animal_events add column batch_id uuid references batches(id) on delete set null;
