-- 118 ROLLBACK. lines_net counts a cash expense twice again, as before 118. The column dl_cash_overlap stays in both
-- views and reads 0 (a view cannot lose a column in place; the front end reads 0 as "no overlap", the old behaviour).
-- 118 can run again afterwards (it accepts this state). ASCII only. ONE DO block.
-- EXPECTED: NOTICE "118 rollback OK: ...".

DO $do$
DECLARE
  c_costs_after CONSTANT text := 'd0c92eb6b46f4e9ccf604cc8bef7a6d3';
  c_pnl_after   CONSTANT text := 'b18fae7231b6c80b55bbab70a09224d4';
  c_costs_rb    CONSTANT text := '4212b12eb469dc8059056af4ea6f2403';
  v_bad bigint;
BEGIN
  SET LOCAL lock_timeout = '5s';
  SET LOCAL search_path = public;
  IF md5(pg_get_viewdef('public.ct_v_rt_costs'::regclass)) <> c_costs_after
     OR md5(pg_get_viewdef('public.ct_v_rt_pnl'::regclass)) <> c_pnl_after THEN
    RAISE EXCEPTION '118 rollback refused: the views are not 118 (never ran, already reversed, or changed since)';
  END IF;
  CREATE TEMP TABLE _118_rb ON COMMIT DROP AS SELECT rt_id, lines_net, dl_cash_overlap FROM public.ct_v_rt_costs;

  CREATE OR REPLACE VIEW public.ct_v_rt_costs AS
   WITH lines AS (
           SELECT ct_cost_lines.rt_id,
              sum(ct_cost_lines.net) FILTER (WHERE ct_cost_lines.category <> 'partner_rate'::text) AS net_other,
              sum(ct_cost_lines.vat) AS vat,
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
          END + COALESCE(dl.trip_value, 0::numeric) + COALESCE(dl.expenses, 0::numeric) AS lines_net,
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
      0::numeric AS dl_cash_overlap
     FROM ct_round_trips rt
       LEFT JOIN lines li ON li.rt_id = rt.id
       LEFT JOIN planned pl ON pl.rt_id = rt.id
       LEFT JOIN v5cost v5c ON v5c.rt_id = rt.id
       LEFT JOIN dl_entries dl ON dl.rt_id = rt.id AND dl.deleted_at IS NULL
       LEFT JOIN ct_v_wear_rate w ON w.truck_id = rt.truck_id;

  SELECT count(*) INTO v_bad FROM public.ct_v_rt_costs c JOIN _118_rb b ON b.rt_id = c.rt_id
   WHERE c.lines_net IS DISTINCT FROM b.lines_net + b.dl_cash_overlap OR c.dl_cash_overlap <> 0;
  IF v_bad <> 0 OR (SELECT count(*) FROM public.ct_v_rt_costs) <> (SELECT count(*) FROM _118_rb) THEN
    RAISE EXCEPTION '118 rollback proof: % trips not back to the old lines_net', v_bad;
  END IF;
  IF md5(pg_get_viewdef('public.ct_v_rt_costs'::regclass)) <> c_costs_rb THEN
    RAISE EXCEPTION '118 rollback proof: ct_v_rt_costs is not the rollback written here';
  END IF;
  RAISE NOTICE '118 rollback OK: lines_net as before 118 on every trip; dl_cash_overlap reads 0';
END $do$;
