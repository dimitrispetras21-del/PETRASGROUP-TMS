-- 118 VERIFY. Read-only. Expected ONE row, every column true.
SELECT
  md5(pg_get_viewdef('public.ct_v_rt_costs'::regclass)) = 'd0c92eb6b46f4e9ccf604cc8bef7a6d3' AS costs_view_ok,
  md5(pg_get_viewdef('public.ct_v_rt_pnl'::regclass)) = 'b18fae7231b6c80b55bbab70a09224d4' AS pnl_view_ok,
  NOT EXISTS (SELECT 1 FROM public.ct_v_rt_costs c JOIN (SELECT rt.id AS rt_id,
           LEAST(GREATEST(COALESCE(cl.cash_gross, 0), 0), GREATEST(COALESCE(dl.expenses, 0), 0)) AS ov
      FROM public.ct_round_trips rt
      LEFT JOIN (SELECT rt_id, sum(net + COALESCE(vat, 0)) AS cash_gross FROM public.ct_cost_lines
                  WHERE rt_id IS NOT NULL AND pay_source = 'CASH' AND category <> 'partner_rate' GROUP BY rt_id) cl
             ON cl.rt_id = rt.id
      LEFT JOIN public.dl_entries dl ON dl.rt_id = rt.id AND dl.deleted_at IS NULL) e ON e.rt_id = c.rt_id
               WHERE c.dl_cash_overlap IS DISTINCT FROM e.ov) AS overlap_ok,
  NOT EXISTS (SELECT 1 FROM public.ct_v_rt_pnl p JOIN public.ct_v_rt_costs c ON c.rt_id = p.id
               WHERE p.dl_cash_overlap IS DISTINCT FROM c.dl_cash_overlap OR p.cost_net IS DISTINCT FROM c.lines_net + c.wear) AS pnl_ok;
