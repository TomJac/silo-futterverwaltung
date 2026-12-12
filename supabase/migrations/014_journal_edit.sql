-- Notizen bearbeiten: Zeitpunkt der letzten Änderung
alter table journal_entries add column edited_at timestamptz;
