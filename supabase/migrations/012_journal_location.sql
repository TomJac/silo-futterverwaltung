-- Notizen einem Abteil (1–4) und einer Bucht (1–4) zuordnen
alter table journal_entries add column compartment int check (compartment between 1 and 4);
alter table journal_entries add column pen int check (pen between 1 and 4);
