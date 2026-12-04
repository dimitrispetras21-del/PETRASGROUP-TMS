-- 119 ROLLBACK. Each row 119 changed gets its old spelling back, read from the audit rows 119 wrote (actor
-- 'migration:119'), only where the country is still the one 119 wrote (a later edit by a user is kept). Each row put
-- back gets its own audit row (actor 'migration:119-rollback'). ASCII only. ONE DO block.
-- EXPECTED: NOTICE "119 rollback OK: ...".

DO $do$
DECLARE
  c_actor CONSTANT text := 'migration:119';
  v_a bigint;
  v_p bigint;
  v_c bigint;
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE actor = c_actor) THEN
    RAISE EXCEPTION '119 rollback refused: no audit rows by % (119 never ran)', c_actor;
  END IF;
  IF EXISTS (SELECT 1 FROM public.audit_log WHERE actor = c_actor || '-rollback') THEN
    RAISE EXCEPTION '119 rollback refused: already reversed';
  END IF;
  CREATE TEMP TABLE _119_back ON COMMIT DROP AS
    SELECT a.table_name AS t, (a.before_data ->> 'id')::bigint AS id, a.before_data ->> 'legacy_id' AS legacy_id,
           a.before_data ->> 'country' AS old_country, a.after_data ->> 'country' AS new_country
      FROM public.audit_log a WHERE a.actor = c_actor;

  INSERT INTO public.audit_log (actor, role, action, table_name, record_id, before_data, after_data, created_at)
  SELECT c_actor || '-rollback', 'system', 'update', b.t, COALESCE(b.legacy_id, b.id::text),
         jsonb_build_object('id', b.id, 'legacy_id', b.legacy_id, 'country', b.new_country),
         jsonb_build_object('id', b.id, 'legacy_id', b.legacy_id, 'country', b.old_country, 'reason', '119 reversed'),
         now()
    FROM _119_back b
   WHERE (b.t = 'partners' AND EXISTS (SELECT 1 FROM public.partners p WHERE p.id = b.id AND p.country = b.new_country))
      OR (b.t = 'clients' AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id = b.id AND c.country = b.new_country));
  GET DIAGNOSTICS v_a = ROW_COUNT;

  UPDATE public.partners p SET country = b.old_country FROM _119_back b
   WHERE b.t = 'partners' AND p.id = b.id AND p.country = b.new_country;
  GET DIAGNOSTICS v_p = ROW_COUNT;
  UPDATE public.clients c SET country = b.old_country FROM _119_back b
   WHERE b.t = 'clients' AND c.id = b.id AND c.country = b.new_country;
  GET DIAGNOSTICS v_c = ROW_COUNT;

  IF v_a <> v_p + v_c THEN
    RAISE EXCEPTION '119 rollback proof: % audit rows for % rows put back', v_a, v_p + v_c;
  END IF;
  RAISE NOTICE '119 rollback OK: % partners and % clients back to their old spelling; % of % kept a later edit',
    v_p, v_c, (SELECT count(*) FROM _119_back) - v_p - v_c, (SELECT count(*) FROM _119_back);
END $do$;
