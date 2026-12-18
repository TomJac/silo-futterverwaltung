-- Notizen können mehrere Abteile/Buchten betreffen
alter table journal_entries add column if not exists spots jsonb;
