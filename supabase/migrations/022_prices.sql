-- Preise: Einstellungen (Zu-/Abschläge, MwSt., wer Preise sieht) und Futterpreis je Lieferung
alter table farms add column if not exists prices jsonb;
alter table deliveries add column if not exists price_eur_dt numeric;
