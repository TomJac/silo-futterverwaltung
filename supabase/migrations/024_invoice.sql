-- Rechnung zum Verkauf
alter table animal_events add column if not exists invoice_no text;
alter table animal_events add column if not exists invoice_date date;
alter table animal_events add column if not exists invoice_address text;
