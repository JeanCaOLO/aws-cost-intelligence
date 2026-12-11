-- Desglose cruzado servicio × proyecto de un período, para las vistas jerárquicas de Costos
-- (servicio → proyectos y proyecto → servicios). Mismo criterio que cost_summary: período más
-- reciente por defecto y '(sin proyecto)' para lo no asignado. SECURITY INVOKER: la RLS de
-- cost_daily_facts deja ver solo a los miembros de finops_members.

CREATE FUNCTION public.cost_service_project(p_period DATE DEFAULT NULL)
RETURNS TABLE (service_code VARCHAR, project TEXT, unblended_cost NUMERIC, net_amortized_cost NUMERIC)
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH period AS (
        SELECT COALESCE(date_trunc('month', p_period)::date, (SELECT MAX(billing_period) FROM public.cost_daily_facts)) AS p
    )
    SELECT f.service_code,
           COALESCE(NULLIF(f.assigned_project, ''), '(sin proyecto)') AS project,
           SUM(f.unblended_cost) AS unblended_cost,
           SUM(f.net_amortized_cost) AS net_amortized_cost
    FROM public.cost_daily_facts f, period
    WHERE f.billing_period = period.p
    GROUP BY 1, 2
    ORDER BY 3 DESC
$$;

REVOKE EXECUTE ON FUNCTION public.cost_service_project(DATE) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.cost_service_project(DATE) TO authenticated;
