-- Durchgang beenden: Abschluss-Buchung mit der Abweichung der Tierbilanz (count kann negativ sein)
alter table animal_events drop constraint animal_events_kind_check;
alter table animal_events add constraint animal_events_kind_check check (kind in ('verkauf', 'verlust', 'umstallung', 'abschluss'));
alter table animal_events drop constraint if exists animal_events_count_check;
alter table animal_events add constraint animal_events_count_check check (count > 0 or kind = 'abschluss');
