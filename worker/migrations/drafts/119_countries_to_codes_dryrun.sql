-- 119 DRY RUN. ASCII only. ONE DO block = ONE statement: its final error undoes everything inside it.
-- AFTER 15:00, BEFORE 119_countries_to_codes.sql. The block between the two "verbatim" lines is
-- 119_countries_to_codes.sql's own, unchanged (tests/sql-119-countries.test.js fails on drift).
-- EXPECTED (the red ERROR is deliberate): NOTICE "119 OK: ..." and then
--   ERROR: P0001: DRY RUN 119 finished - EVERYTHING UNDONE, nothing kept.
-- Any other error = stop, 119 is not run.

DO $dry$
BEGIN
  -- ===== 119_countries_to_codes.sql, verbatim =====
DECLARE
  -- ===== CONSTANTS (119) - the dry run, the rollback and verify name the same values =====
  c_actor CONSTANT text := 'migration:119';
  -- the only spellings converted; anything else outside a code, EU-Other or empty stops the migration
  c_map   CONSTANT jsonb := jsonb_build_object('Greece', 'GR', 'GREECE', 'GR', U&'\0395\039B\039B\0391\0394\0391', 'GR',
                                               'NORTH MACEDONIA', 'MK', 'POLAND', 'PL', 'ROMANIA', 'RO');
  v_unknown text;
  v_p bigint;
  v_c bigint;
  v_a bigint;
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF EXISTS (SELECT 1 FROM public.audit_log WHERE actor = c_actor) THEN
    RAISE EXCEPTION '119 refused: audit_log already holds rows by % (119 ran before?): run the verify file', c_actor;
  END IF;
  SELECT string_agg(DISTINCT t || ': ' || country, ', ') INTO v_unknown FROM (
      SELECT 'partners' AS t, country FROM public.partners
      UNION ALL SELECT 'clients', country FROM public.clients) x
   WHERE country IS NOT NULL AND country !~ '^[A-Z]{2}$' AND country <> 'EU-Other' AND NOT c_map ? country;
  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION '119 refused: spellings not in the list, nothing guessed: %', v_unknown;
  END IF;

  INSERT INTO public.audit_log (actor, role, action, table_name, record_id, before_data, after_data, created_at)
  SELECT c_actor, 'system', 'update', t, rid,
         jsonb_build_object('id', id, 'legacy_id', legacy_id, 'country', country),
         jsonb_build_object('id', id, 'legacy_id', legacy_id, 'country', c_map ->> country,
                            'reason', 'country stored as its code (owner 5/9/2026, 27/11/2026)'),
         now()
    FROM (SELECT 'partners' AS t, id, legacy_id, COALESCE(legacy_id, id::text) AS rid, country FROM public.partners
           WHERE c_map ? country
          UNION ALL
          SELECT 'clients', id, legacy_id, COALESCE(legacy_id, id::text), country FROM public.clients
           WHERE c_map ? country) x;
  GET DIAGNOSTICS v_a = ROW_COUNT;

  UPDATE public.partners SET country = c_map ->> country WHERE c_map ? country;
  GET DIAGNOSTICS v_p = ROW_COUNT;
  UPDATE public.clients SET country = c_map ->> country WHERE c_map ? country;
  GET DIAGNOSTICS v_c = ROW_COUNT;

  -- proofs: one audit row per changed row; no name left; every stored value a code, EU-Other or empty
  IF v_a <> v_p + v_c THEN
    RAISE EXCEPTION '119 proof: % audit rows for % changed rows', v_a, v_p + v_c;
  END IF;
  IF EXISTS (SELECT 1 FROM public.partners WHERE country IS NOT NULL AND country !~ '^[A-Z]{2}$')
     OR EXISTS (SELECT 1 FROM public.clients WHERE country IS NOT NULL AND country !~ '^[A-Z]{2}$' AND country <> 'EU-Other') THEN
    RAISE EXCEPTION '119 proof: a country is still not a code';
  END IF;
  RAISE NOTICE '119 OK: % partners and % clients now hold the code; % audit rows; EU-Other and empty untouched',
    v_p, v_c, v_a;
END;
  -- ===== end of the verbatim block =====
  RAISE EXCEPTION 'DRY RUN 119 finished - EVERYTHING UNDONE, nothing kept.';
END $dry$;
