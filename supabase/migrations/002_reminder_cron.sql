-- Tägliche Bestell-Erinnerung per Web-Push, 7:00 Uhr deutscher Winterzeit (06:00 UTC).
-- Vorher <PROJECT_REF> und <SERVICE_ROLE_KEY> ersetzen (siehe README) und die
-- Extensions pg_cron und pg_net im Supabase-Dashboard aktivieren.
select cron.schedule('silo-reorder-check', '0 6 * * *', $$
  select net.http_post(
    url := 'https://<PROJECT_REF>.supabase.co/functions/v1/reorder-check',
    headers := jsonb_build_object('Authorization', 'Bearer <SERVICE_ROLE_KEY>', 'Content-Type', 'application/json'),
    body := '{}'::jsonb
  )
$$);
