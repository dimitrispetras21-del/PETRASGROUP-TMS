-- 118 DRY RUN. ASCII only. ONE DO block = ONE statement: its final error undoes everything inside it.
-- BEFORE 118_cash_counted_once.sql. The block between the two "verbatim" lines is 118_cash_counted_once.sql's own,
-- unchanged (tests/sql-118-cash-once.test.js fails on drift).
-- EXPECTED (the red ERROR is deliberate): NOTICE "118 OK: ..." and then
--   ERROR: P0001: DRY RUN 118 finished - EVERYTHING UNDONE, nothing kept.
-- Any other error = stop, 118 is not run.

DO $dry$
BEGIN
  -- ===== 118_cash_counted_once.sql, verbatim =====
DECLARE
  -- ===== CONSTANTS (118) - the dry run, the rollback and verify name the same values =====
  c_costs_before CONSTANT text := '32945bb70c7f33cab47f2f0c2f8c9d2b';  -- ct_v_rt_costs, production 4/12/2026
  c_pnl_before   CONSTANT text := '64e90e0dcb8d1d970b6ba7ddaed28983';  -- ct_v_rt_pnl, production 4/12/2026
  c_costs_rb     CONSTANT text := '4212b12eb469dc8059056af4ea6f2403';  -- ct_v_rt_costs after 118's rollback
  c_costs_after  CONSTANT text := 'd0c92eb6b46f4e9ccf604cc8bef7a6d3';  -- ct_v_rt_costs after 118
  c_pnl_after    CONSTANT text := 'b18fae7231b6c80b55bbab70a09224d4';  -- ct_v_rt_pnl after 118
  v_costs text;
  v_pnl   text;
  v_rows  bigint;
  v_n     bigint;
  v_sum   numeric;
  v_bad   bigint;
BEGIN
  SET LOCAL lock_timeout = '5s';
  SET LOCAL search_path = public;
  v_costs := md5(pg_get_viewdef('public.ct_v_rt_costs'::regclass));
  v_pnl := md5(pg_get_viewdef('public.ct_v_rt_pnl'::regclass));
  IF v_costs = c_costs_after THEN
    RAISE EXCEPTION '118 refused: ct_v_rt_costs is already 118 (ran before?): run the verify file';
  END IF;
  IF NOT ((v_costs = c_costs_before AND v_pnl = c_pnl_before) OR (v_costs = c_costs_rb AND v_pnl = c_pnl_after)) THEN
    RAISE EXCEPTION '118 refused: the views changed since 4/12/2026 (ct_v_rt_costs %, ct_v_rt_pnl %): not overwritten', v_costs, v_pnl;
  END IF;

  CREATE TEMP TABLE _118_before ON COMMIT DROP AS SELECT rt_id, lines_net FROM public.ct_v_rt_costs;
  CREATE TEMP TABLE _118_expect ON COMMIT DROP AS
    SELECT rt.id AS rt_id,
           LEAST(GREATEST(COALESCE(cl.cash_gross, 0), 0), GREATEST(COALESCE(dl.expenses, 0), 0)) AS ov
      FROM public.ct_round_trips rt
      LEFT JOIN (SELECT rt_id, sum(net + COALESCE(vat, 0)) AS cash_gross FROM public.ct_cost_lines
                  WHERE rt_id IS NOT NULL AND pay_source = 'CASH' AND category <> 'partner_rate' GROUP BY rt_id) cl
             ON cl.rt_id = rt.id
      LEFT JOIN public.dl_entries dl ON dl.rt_id = rt.id AND dl.deleted_at IS NULL;
  SELECT count(*) INTO v_rows FROM _118_before;

  CREATE OR REPLACE VIEW public.ct_v_rt_costs AS
   WITH lines AS (
           SELECT ct_cost_lines.rt_id,
              sum(ct_cost_lines.net) FILTER (WHERE ct_cost_lines.category <> 'partner_rate'::text) AS net_other,
              sum(ct_cost_lines.vat) AS vat,
              sum(ct_cost_lines.net + COALESCE(ct_cost_lines.vat, 0::numeric)) FILTER (WHERE ct_cost_lines.pay_source = 'CASH'::text AND ct_cost_lines.category <> 'partner_rate'::text) AS cash_gross,
              sum(ct_cost_lines.net) FILTER (WHERE ct_cost_lines.category = 'partner_rate'::text) AS partner_invoiced
             FROM ct_cost_lines
            WHERE ct_cost_lines.rt_id IS NOT NULL
            GROUP BY ct_cost_lines.rt_id
          ), carried AS (
           SELECT l.rt_id,
              o.id AS order_id
             FROM ct_rt_legs l
               JOIN orders o ON o.id = l.order_id
          UNION
           SELECT l.rt_id,
              s.id
             FROM ct_rt_legs l
               JOIN orders o ON o.id = l.order_id AND o.parent_order_id IS NOT NULL
               JOIN orders s ON s.parent_order_id = o.parent_order_id AND s.id <> o.id AND s.deleted_at IS NULL AND s.partner_id IS NOT NULL
            WHERE NOT (EXISTS ( SELECT 1
                     FROM ct_rt_legs l2
                       JOIN ct_round_trips r2 ON r2.id = l2.rt_id
                    WHERE l2.order_id = s.id AND r2.status <> 'cancelled'::text))
          ), planned AS (
           SELECT x.rt_id,
              sum(x.partner_rate) AS partner_planned
             FROM ( SELECT c.rt_id,
                      pa.partner_rate
                     FROM carried c
                       JOIN LATERAL ( SELECT pa_1.partner_rate
                             FROM partner_assignments pa_1
                            WHERE pa_1.order_id = c.order_id AND pa_1.deleted_at IS NULL AND pa_1.status <> 'Cancelled'::text
                            ORDER BY pa_1.id DESC
                           LIMIT 1) pa ON true
                  UNION ALL
                   SELECT l.rt_id,
                      nl.partner_rate
                     FROM ct_rt_legs l
                       JOIN national_loads nl ON nl.id = l.nat_load_id
                    WHERE nl.deleted_at IS NULL AND COALESCE(nl.is_partner_trip, false) AND nl.partner_rate IS NOT NULL
                  UNION ALL
                   SELECT pc.rt_id,
                      pc.planned
                     FROM ct_v_rt_partner_cost pc
                    WHERE pc.planned IS NOT NULL) x
            GROUP BY x.rt_id
          ), v5cost AS (
           SELECT pc.rt_id,
              sum(pc.cost) AS partner_cost
             FROM ct_v_rt_partner_cost pc
            GROUP BY pc.rt_id
          )
   SELECT rt.id AS rt_id,
      COALESCE(li.net_other, 0::numeric) +
          CASE
              WHEN rt.model = 2 THEN COALESCE(v5c.partner_cost, 0::numeric)
              ELSE COALESCE(NULLIF(li.partner_invoiced, 0::numeric), pl.partner_planned, 0::numeric)
          END + COALESCE(dl.trip_value, 0::numeric) + COALESCE(dl.expenses, 0::numeric) - LEAST(GREATEST(COALESCE(li.cash_gross, 0::numeric), 0::numeric), GREATEST(COALESCE(dl.expenses, 0::numeric), 0::numeric)) AS lines_net,
      COALESCE(li.vat, 0::numeric) AS vat,
          CASE
              WHEN rt.trip_type = 'OWNED'::text AND rt.total_km IS NOT NULL THEN round(COALESCE(w.eur_per_km, ct_setting('wear_fallback_eur_km'::text)) * rt.total_km::numeric, 2)
              ELSE 0::numeric
          END AS wear,
      dl.trip_value AS dl_trip_value,
      dl.expenses AS dl_expenses,
      dl.id IS NOT NULL AND dl.trip_value IS NULL AS driver_pay_pending,
      rt.trip_type = 'OWNED'::text AND rt.driver_id IS NOT NULL AND dl.id IS NULL AS driver_pay_missing,
      COALESCE(pl.partner_planned, 0::numeric) AS partner_planned,
      COALESCE(li.partner_invoiced, 0::numeric) AS partner_invoiced,
      LEAST(GREATEST(COALESCE(li.cash_gross, 0::numeric), 0::numeric), GREATEST(COALESCE(dl.expenses, 0::numeric), 0::numeric)) AS dl_cash_overlap
     FROM ct_round_trips rt
       LEFT JOIN lines li ON li.rt_id = rt.id
       LEFT JOIN planned pl ON pl.rt_id = rt.id
       LEFT JOIN v5cost v5c ON v5c.rt_id = rt.id
       LEFT JOIN dl_entries dl ON dl.rt_id = rt.id AND dl.deleted_at IS NULL
       LEFT JOIN ct_v_wear_rate w ON w.truck_id = rt.truck_id;

  CREATE OR REPLACE VIEW public.ct_v_rt_pnl AS
   SELECT rt.id,
      rt.code,
      rt.scope,
      rt.trip_type,
      rt.truck_id,
      rt.driver_id,
      rt.partner_id,
      rt.date_start,
      rt.date_end,
      rt.status,
      rt.total_km,
      r.revenue,
      c.lines_net + c.wear AS cost_net,
      c.vat AS cost_vat,
      c.lines_net + c.wear + c.vat AS cost_gross,
      r.revenue - (c.lines_net + c.wear + c.vat) AS profit_worst,
      r.revenue - (c.lines_net + c.wear) AS profit_ex_vat,
          CASE
              WHEN r.revenue > 0::numeric THEN round((r.revenue - (c.lines_net + c.wear + c.vat)) / r.revenue * 100::numeric, 1)
              ELSE NULL::numeric
          END AS margin_worst_pct,
          CASE
              WHEN r.revenue > 0::numeric THEN round((r.revenue - (c.lines_net + c.wear)) / r.revenue * 100::numeric, 1)
              ELSE NULL::numeric
          END AS margin_ex_vat_pct,
      c.dl_trip_value,
      c.dl_expenses,
      c.driver_pay_pending,
      c.driver_pay_missing,
      c.partner_planned,
      c.partner_invoiced,
      r.revenue_intl,
      r.revenue_natl,
      rt.model = 2 AND (EXISTS ( SELECT 1
             FROM ct_v_rt_partner_cost pc
            WHERE pc.rt_id = rt.id AND pc.rate_missing)) AS partner_rate_missing,
      r.revenue_missing AS v5_revenue_missing,
      c.dl_cash_overlap
     FROM ct_round_trips rt
       JOIN ct_v_rt_revenue r ON r.rt_id = rt.id
       JOIN ct_v_rt_costs c ON c.rt_id = rt.id
    WHERE rt.status <> 'cancelled'::text;

  -- proofs: the same trips; each one's lines_net fell by exactly its overlap, and the overlap is the one computed from
  -- the base tables apart from the view; the P&L view carries the same column
  IF (SELECT count(*) FROM public.ct_v_rt_costs) <> v_rows THEN
    RAISE EXCEPTION '118 proof: ct_v_rt_costs row count changed';
  END IF;
  SELECT count(*) INTO v_bad FROM public.ct_v_rt_costs c
    JOIN _118_before b ON b.rt_id = c.rt_id JOIN _118_expect e ON e.rt_id = c.rt_id
   WHERE c.dl_cash_overlap IS DISTINCT FROM e.ov OR c.lines_net IS DISTINCT FROM b.lines_net - e.ov;
  IF v_bad <> 0 THEN
    RAISE EXCEPTION '118 proof: % trips where lines_net did not fall by exactly the cash overlap', v_bad;
  END IF;
  SELECT count(*) INTO v_bad FROM public.ct_v_rt_pnl p JOIN public.ct_v_rt_costs c ON c.rt_id = p.id
   WHERE p.dl_cash_overlap IS DISTINCT FROM c.dl_cash_overlap OR p.cost_net IS DISTINCT FROM c.lines_net + c.wear;
  IF v_bad <> 0 THEN
    RAISE EXCEPTION '118 proof: ct_v_rt_pnl disagrees with ct_v_rt_costs on % trips', v_bad;
  END IF;
  IF md5(pg_get_viewdef('public.ct_v_rt_costs'::regclass)) <> c_costs_after
     OR md5(pg_get_viewdef('public.ct_v_rt_pnl'::regclass)) <> c_pnl_after THEN
    RAISE EXCEPTION '118 proof: the new views are not the ones written here';
  END IF;
  SELECT count(*) FILTER (WHERE ov > 0), COALESCE(sum(ov), 0) INTO v_n, v_sum FROM _118_expect;
  RAISE NOTICE '118 OK: % trips, % of them had a cash expense counted twice, % EUR now counted once (their profit rises by it)',
    v_rows, v_n, v_sum;
END;
  -- ===== end of the verbatim block =====
  RAISE EXCEPTION 'DRY RUN 118 finished - EVERYTHING UNDONE, nothing kept.';
END $dry$;
