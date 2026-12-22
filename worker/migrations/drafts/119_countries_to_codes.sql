-- 119 - PARTNERS AND CLIENTS: THE COUNTRY IS STORED AS ITS CODE (ValueDriven 4/12/2026, ops T212).
-- The owner's rule of 5/9/2026: the stored country is the ISO 3166-1 alpha-2 code (GR, BG). Locations, vehicles and
-- orders keep it; partners and clients still held names, because 015 never ran. The owner, email 27/11/2026: "let's go with
-- the abbreviation" (the code). Measured 4/12/2026 on the local copy of that day's dump: 406 rows hold a name,
-- 8 spellings, every one of them listed below; nothing is guessed (an unlisted spelling stops the migration).
--   partners: "Greece" 397, "GREECE" 1, "NORTH MACEDONIA" 2, "POLAND" 1
--   clients:  "GREECE" 3, "ROMANIA" 1, and the Greek capital word for Greece 1
-- NOT touched: "EU-Other" (143 clients; the owner's choice, it stays as it is), empty countries (22 partners), 015
-- (its countries table, foreign keys and EU-Other to NULL are not this decision). Every save already writes the code
-- (PR #350), so no new name arrives.
-- DRAFT. The owner (or ValueDriven with his yes) runs it in the Supabase SQL editor AFTER 15:00, one step at a time:
--   1. 119_countries_to_codes_dryrun.sql   this block + its proofs, then a deliberate error: NOTHING kept
--   2. 119_countries_to_codes.sql          (this file)
--   3. 119_countries_to_codes_verify.sql   read-only, one row, every column true
-- No Worker or front-end change. ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES: partners.country and clients.country on the rows above, nothing else. Each changed row gets one
-- audit_log row (actor 'migration:119', action 'update', before and after hold id, legacy_id and country), so the
-- History page shows it and the rollback knows what to put back.
-- RUNTIME: about 406 rows, under a second.
-- REVERSE: 119_countries_to_codes_rollback.sql (each row back to its old spelling, from those audit rows).
-- EXPECTED: NOTICE "119 OK: ..."; then verify: every column true.

DO $do$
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
END $do$;
