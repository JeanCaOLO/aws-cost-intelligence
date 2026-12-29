-- Filtro por cuenta en las RPC del dashboard y en la conciliación. NULL = todas las visibles.
-- La RLS sigue decidiendo qué cuentas ve cada usuario: el filtro solo reduce, nunca amplía.
-- Los parámetros nuevos son opcionales: las llamadas anteriores siguen funcionando.

DROP FUNCTION public.cost_summary(DATE);
DROP FUNCTION public.cost_service_project(DATE);
DROP FUNCTION public.live_burn_rate(INT);

CREATE FUNCTION public.cost_summary(p_period DATE DEFAULT NULL, p_account_id VARCHAR DEFAULT NULL) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH period AS (
        SELECT COALESCE(date_trunc('month', p_period)::date, (SELECT MAX(billing_period) FROM public.cost_daily_facts
                          WHERE p_account_id IS NULL OR account_id = p_account_id)) AS p
    ), facts AS (
        SELECT f.* FROM public.cost_daily_facts f, period WHERE f.billing_period = period.p
          AND (p_account_id IS NULL OR f.account_id = p_account_id)
    )
    SELECT jsonb_build_object(
        'billing_period', (SELECT p FROM period),
        'total_unblended', COALESCE((SELECT SUM(unblended_cost) FROM facts), 0),
        'total_net_amortized', COALESCE((SELECT SUM(net_amortized_cost) FROM facts), 0),
        'unallocated_unblended', COALESCE((SELECT SUM(unblended_cost) FROM facts WHERE allocation_method = 'unallocated'), 0),
        'by_service', COALESCE((
            SELECT jsonb_agg(s ORDER BY s.unblended_cost DESC) FROM (
                SELECT service_code, SUM(unblended_cost) AS unblended_cost, SUM(net_amortized_cost) AS net_amortized_cost
                FROM facts GROUP BY service_code) s), '[]'::jsonb),
        'by_account', COALESCE((
            SELECT jsonb_agg(a ORDER BY a.unblended_cost DESC) FROM (
                SELECT f.account_id, acc.account_name, SUM(f.unblended_cost) AS unblended_cost,
                       SUM(f.net_amortized_cost) AS net_amortized_cost
                FROM facts f LEFT JOIN public.aws_accounts acc ON acc.account_id = f.account_id
                GROUP BY f.account_id, acc.account_name) a), '[]'::jsonb),
        'by_project', COALESCE((
            SELECT jsonb_agg(pr ORDER BY pr.unblended_cost DESC) FROM (
                SELECT COALESCE(NULLIF(assigned_project, ''), '(sin proyecto)') AS project,
                       SUM(unblended_cost) AS unblended_cost, SUM(net_amortized_cost) AS net_amortized_cost
                FROM facts GROUP BY 1) pr), '[]'::jsonb)
    )
$$;

CREATE OR REPLACE FUNCTION public.cost_daily(p_period DATE DEFAULT NULL, p_account_id VARCHAR DEFAULT NULL)
RETURNS TABLE (usage_date DATE, unblended_cost NUMERIC, net_amortized_cost NUMERIC)
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT f.usage_date, SUM(f.unblended_cost), SUM(f.net_amortized_cost)
    FROM public.cost_daily_facts f
    WHERE f.billing_period = COALESCE(date_trunc('month', p_period)::date,
                                      (SELECT MAX(billing_period) FROM public.cost_daily_facts
                          WHERE p_account_id IS NULL OR account_id = p_account_id))
      AND (p_account_id IS NULL OR f.account_id = p_account_id)
    GROUP BY f.usage_date ORDER BY f.usage_date
$$;

CREATE FUNCTION public.cost_service_project(p_period DATE DEFAULT NULL, p_account_id VARCHAR DEFAULT NULL)
RETURNS TABLE (service_code VARCHAR, project TEXT, unblended_cost NUMERIC, net_amortized_cost NUMERIC)
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH period AS (
        SELECT COALESCE(date_trunc('month', p_period)::date, (SELECT MAX(billing_period) FROM public.cost_daily_facts
                          WHERE p_account_id IS NULL OR account_id = p_account_id)) AS p
    )
    SELECT f.service_code,
           COALESCE(NULLIF(f.assigned_project, ''), '(sin proyecto)') AS project,
           SUM(f.unblended_cost) AS unblended_cost,
           SUM(f.net_amortized_cost) AS net_amortized_cost
    FROM public.cost_daily_facts f, period
    WHERE f.billing_period = period.p AND (p_account_id IS NULL OR f.account_id = p_account_id)
    GROUP BY 1, 2
    ORDER BY 3 DESC
$$;

CREATE FUNCTION public.live_burn_rate(p_hours INT DEFAULT 24, p_account_id VARCHAR DEFAULT NULL) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH latest AS (
        SELECT COALESCE(SUM(estimated_hourly_usd), 0) AS current_hourly
        FROM public.live_hourly_burn_rate
        WHERE snapshot_hour = (SELECT MAX(snapshot_hour) FROM public.live_hourly_burn_rate
                               WHERE p_account_id IS NULL OR account_id = p_account_id)
          AND (p_account_id IS NULL OR account_id = p_account_id)
    ), series AS (
        SELECT snapshot_hour,
               COALESCE(SUM(estimated_hourly_usd) FILTER (WHERE status = 'estimated_live'), 0) AS estimated_hourly_usd,
               COALESCE(SUM(estimated_hourly_usd) FILTER (WHERE status = 'superseded_by_cur'), 0) AS superseded_hourly_usd
        FROM public.live_hourly_burn_rate
        WHERE snapshot_hour >= date_trunc('hour', NOW()) - make_interval(hours => LEAST(GREATEST(p_hours, 1), 744))
          AND (p_account_id IS NULL OR account_id = p_account_id)
        GROUP BY snapshot_hour
    )
    SELECT jsonb_build_object(
        'current_hourly_usd', latest.current_hourly,
        'projected_monthly_usd', latest.current_hourly * 730,
        'series', COALESCE((SELECT jsonb_agg(s ORDER BY s.snapshot_hour) FROM series s), '[]'::jsonb)
    ) FROM latest
$$;

REVOKE EXECUTE ON FUNCTION public.cost_summary(DATE, VARCHAR), public.cost_service_project(DATE, VARCHAR),
    public.live_burn_rate(INT, VARCHAR) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.cost_summary(DATE, VARCHAR), public.cost_service_project(DATE, VARCHAR),
    public.live_burn_rate(INT, VARCHAR) TO authenticated;

-- Cuentas que trae el CUR conciliado. Una cuenta cargada desde Cost Explorer no tiene conciliación.
ALTER TABLE public.bill_reconciliation ADD COLUMN account_ids VARCHAR(12)[] NOT NULL DEFAULT '{}';
UPDATE public.bill_reconciliation r SET account_ids = COALESCE((
    SELECT array_agg(DISTINCT f.account_id) FROM public.cost_daily_facts f
    WHERE f.billing_period = r.billing_period AND f.operation IS DISTINCT FROM 'CostExplorer'), '{}');
