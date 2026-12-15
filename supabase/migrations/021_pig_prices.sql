-- Ferkelpreise je Woche (VEZG-Vereinigungspreis, von Hand eingetragen)
alter table farms add column if not exists pig_prices jsonb not null default '[]'::jsonb;
