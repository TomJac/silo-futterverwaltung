-- Ort eines Verlusts: Abteil + Bucht, oder die Krankenbucht des Abteils (Tenne: nur Bucht)
alter table animal_events add column compartment smallint check (compartment between 1 and 4);
alter table animal_events add column pen smallint check (pen between 1 and 4);
alter table animal_events add column sick_bay boolean not null default false;
