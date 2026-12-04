-- 119 VERIFY. Read-only. Expected ONE row, every column true.
SELECT
  EXISTS (SELECT 1 FROM public.audit_log WHERE actor = 'migration:119') AS ran,
  NOT EXISTS (SELECT 1 FROM public.partners WHERE country IS NOT NULL AND country !~ '^[A-Z]{2}$') AS partners_codes,
  NOT EXISTS (SELECT 1 FROM public.clients WHERE country IS NOT NULL AND country !~ '^[A-Z]{2}$' AND country <> 'EU-Other') AS clients_codes,
  (SELECT count(*) FROM public.audit_log WHERE actor = 'migration:119')
    = (SELECT count(*) FROM public.audit_log WHERE actor = 'migration:119' AND after_data ->> 'country' ~ '^[A-Z]{2}$') AS audit_ok;
