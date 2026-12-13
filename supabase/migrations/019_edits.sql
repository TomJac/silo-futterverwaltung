-- Alle Eingaben korrigierbar: wer hat zuletzt wann geändert
alter table deliveries add column edited_at timestamptz, add column edited_by text;
alter table mixes add column edited_at timestamptz, add column edited_by text;
alter table animal_events add column edited_at timestamptz, add column edited_by text;
alter table stock_corrections add column edited_at timestamptz, add column edited_by text;
alter table batches add column edited_at timestamptz, add column edited_by text;
