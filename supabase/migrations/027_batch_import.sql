-- Ist-Werte laut Abrechnung (Excel-Import alter Durchgänge)
alter table batches add column if not exists buy_net_eur numeric;
alter table batches add column if not exists buy_basis_eur numeric;
alter table batches add column if not exists feed_import jsonb;
alter table batches add column if not exists cost_override jsonb;
alter table animal_events add column if not exists price_net_eur numeric;
alter table animal_events add column if not exists basis_eur numeric;
