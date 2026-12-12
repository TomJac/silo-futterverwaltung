-- Durchgänge belegen einzelne Abteile (leer = ganzer Stall)
alter table batches add column compartments smallint[];
