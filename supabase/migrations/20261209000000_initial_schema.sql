-- AWS Cost Intelligence — esquema inicial (blueprint §4) sobre Supabase.
--
-- Modelo de acceso:
--   * Los workers Python (CUR, tarifas, organización, live) escriben con la conexión directa
--     de Postgres (rol postgres / service_role), que omite RLS.
--   * Los usuarios del frontend (rol authenticated) solo leen, y solo si están en finops_members.
--   * Los escenarios del simulador los inserta la API del simulador (calcula los totales en el
--     servidor); el usuario puede leerlos y borrar los propios.

-- ---------------------------------------------------------------------------------------------
-- 0. Miembros autorizados y helpers
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.finops_members (
    user_id     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role        VARCHAR(16) NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer', 'admin')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE FUNCTION public.is_finops_member() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.finops_members WHERE user_id = auth.uid()) $$;

CREATE FUNCTION public.is_finops_admin() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.finops_members WHERE user_id = auth.uid() AND role = 'admin') $$;

-- ---------------------------------------------------------------------------------------------
-- 1. Cuentas de la AWS Organization
-- ---------------------------------------------------------------------------------------------
CREATE TABLE public.aws_accounts (
    account_id          VARCHAR(12) PRIMARY KEY,
    account_name        VARCHAR(128) NOT NULL,
    email               VARCHAR(255),
    environment         VARCHAR(32) DEFAULT 'unassigned',
    business_unit       VARCHAR(64),
    role_arn            TEXT NOT NULL,
    is_active           BOOLEAN DEFAULT TRUE,
    last_synced_at      TIMESTAMPTZ
);

-- 2. Inventario vivo de recursos (Resource Explorer + EventBridge + Describe APIs)
CREATE TABLE public.resources_inventory (
    id                  BIGSERIAL PRIMARY KEY,
    account_id          VARCHAR(12) REFERENCES public.aws_accounts(account_id),
    region              VARCHAR(32) NOT NULL,
    service_code        VARCHAR(64) NOT NULL,
    resource_type       VARCHAR(128) NOT NULL,
    resource_arn        TEXT UNIQUE NOT NULL,
    resource_id         TEXT NOT NULL,
    state               VARCHAR(32),
    config              JSONB NOT NULL DEFAULT '{}',
    tags                JSONB NOT NULL DEFAULT '{}',
    utilization_metrics JSONB NOT NULL DEFAULT '{}',
    first_seen_at       TIMESTAMPTZ DEFAULT NOW(),
    last_seen_at        TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_res_lookup ON public.resources_inventory (account_id, service_code, resource_id);
CREATE INDEX idx_res_tags ON public.resources_inventory USING GIN (tags);

-- 3. Hechos diarios oficiales de costos (100% de la factura CUR 2.0)
CREATE TABLE public.cost_daily_facts (
    id                  BIGSERIAL PRIMARY KEY,
    billing_period      DATE NOT NULL,
    usage_date          DATE NOT NULL,
    account_id          VARCHAR(12) NOT NULL,
    region              VARCHAR(32) DEFAULT 'global',
    service_code        VARCHAR(64) NOT NULL,
    usage_type          VARCHAR(255) NOT NULL,
    operation           VARCHAR(128),
    resource_id         TEXT,
    line_item_type      VARCHAR(64) NOT NULL,
    usage_amount        NUMERIC(24, 8) NOT NULL DEFAULT 0,
    pricing_unit        VARCHAR(64),
    unblended_cost      NUMERIC(18, 6) NOT NULL DEFAULT 0,
    net_amortized_cost  NUMERIC(18, 6) NOT NULL DEFAULT 0,
    allocation_method   VARCHAR(24) NOT NULL DEFAULT 'direct', -- direct | shared_rule | unallocated
    assigned_project    VARCHAR(128),
    tags                JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_cost_period_acc ON public.cost_daily_facts (billing_period, usage_date, account_id);
CREATE INDEX idx_cost_service ON public.cost_daily_facts (billing_period, service_code);
CREATE INDEX idx_cost_tags ON public.cost_daily_facts USING GIN (tags);

-- 4. Control de conciliación 100% (CUR Parquet vs PostgreSQL)
CREATE TABLE public.bill_reconciliation (
    billing_period          DATE PRIMARY KEY,
    cur_assembly_id         VARCHAR(64) NOT NULL,
    cur_row_count           BIGINT NOT NULL,
    cur_total_unblended     NUMERIC(18, 6) NOT NULL,
    db_total_unblended      NUMERIC(18, 6) NOT NULL,
    variance_amount         NUMERIC(18, 6) GENERATED ALWAYS AS (cur_total_unblended - db_total_unblended) STORED,
    cur_total_net_amortized NUMERIC(18, 6) NOT NULL,
    status                  VARCHAR(24) NOT NULL CHECK (status IN ('reconciled', 'mismatch')),
    reconciled_at           TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Capa Live: eventos de infraestructura en tiempo real (EventBridge -> SQS)
CREATE TABLE public.live_resource_events (
    event_id              VARCHAR(128) PRIMARY KEY,
    event_time            TIMESTAMPTZ NOT NULL,
    account_id            VARCHAR(12) NOT NULL,
    region                VARCHAR(32) NOT NULL,
    service_code          VARCHAR(64) NOT NULL,
    event_name            VARCHAR(128) NOT NULL,
    resource_id           TEXT,
    hourly_cost_delta_usd NUMERIC(14, 6) NOT NULL DEFAULT 0,
    monthly_impact_usd    NUMERIC(14, 4) NOT NULL DEFAULT 0,
    raw_detail            JSONB NOT NULL DEFAULT '{}',
    processed_at          TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_live_events_time ON public.live_resource_events (event_time DESC, account_id);

-- 6. Capa Live: serie horaria de burn rate estimado hasta la llegada de CUR 2.0
CREATE TABLE public.live_hourly_burn_rate (
    snapshot_hour         TIMESTAMPTZ NOT NULL,
    account_id            VARCHAR(12) NOT NULL,
    service_code          VARCHAR(64) NOT NULL,
    estimated_hourly_usd  NUMERIC(14, 6) NOT NULL DEFAULT 0,
    status                VARCHAR(24) NOT NULL DEFAULT 'estimated_live'
                          CHECK (status IN ('estimated_live', 'superseded_by_cur')),
    alert_triggered       BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (snapshot_hour, account_id, service_code)
);

-- 7. Caché local de AWS Price List Bulk API
CREATE TABLE public.pricing_catalog_cache (
    sku                 VARCHAR(64) NOT NULL,
    rate_code           VARCHAR(128) PRIMARY KEY,
    service_code        VARCHAR(64) NOT NULL,
    region              VARCHAR(32) NOT NULL,
    product_family      VARCHAR(128),
    usage_type          VARCHAR(255),
    attributes          JSONB NOT NULL,
    unit                VARCHAR(64) NOT NULL,
    begin_range         NUMERIC(24, 4) DEFAULT 0,
    end_range           NUMERIC(24, 4),
    price_per_unit_usd  NUMERIC(18, 10) NOT NULL,
    effective_date      DATE NOT NULL,
    synced_at           TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_pricing_lookup ON public.pricing_catalog_cache (service_code, region, product_family);
CREATE INDEX idx_pricing_attrs ON public.pricing_catalog_cache USING GIN (attributes);

-- 8. Escenarios y trazabilidad del simulador
CREATE TABLE public.simulation_scenarios (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                VARCHAR(160) NOT NULL,
    description         TEXT,
    target_region       VARCHAR(32) NOT NULL DEFAULT 'us-east-1',
    business_drivers    JSONB NOT NULL DEFAULT '{}',
    discount_profile    JSONB NOT NULL DEFAULT '{"savings_plan_pct": 0, "edp_pct": 0, "free_tier": false}',
    total_monthly_usd   NUMERIC(18, 4) NOT NULL DEFAULT 0,
    created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ DEFAULT NOW(),
    updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE public.simulation_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scenario_id         UUID REFERENCES public.simulation_scenarios(id) ON DELETE CASCADE,
    service_code        VARCHAR(64) NOT NULL,
    component_name      VARCHAR(128) NOT NULL,
    inputs              JSONB NOT NULL,
    formula_trace       JSONB NOT NULL,
    monthly_cost_usd    NUMERIC(18, 4) NOT NULL
);
CREATE INDEX idx_sim_items_scenario ON public.simulation_items (scenario_id);

-- ---------------------------------------------------------------------------------------------
-- RLS: lectura solo para miembros; escritura solo por workers/API (omiten RLS)
-- ---------------------------------------------------------------------------------------------
ALTER TABLE public.finops_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aws_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resources_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_daily_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_reconciliation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_resource_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_hourly_burn_rate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_catalog_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulation_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.simulation_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY members_read_self ON public.finops_members
    FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_finops_admin()));

CREATE POLICY members_read ON public.aws_accounts FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.resources_inventory FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.cost_daily_facts FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.bill_reconciliation FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.live_resource_events FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.live_hourly_burn_rate FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.pricing_catalog_cache FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.simulation_scenarios FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));
CREATE POLICY members_read ON public.simulation_items FOR SELECT TO authenticated USING ((SELECT public.is_finops_member()));

CREATE POLICY owner_or_admin_delete ON public.simulation_scenarios FOR DELETE TO authenticated
    USING ((SELECT public.is_finops_member()) AND (created_by = (SELECT auth.uid()) OR (SELECT public.is_finops_admin())));

-- anon no ve nada de la plataforma
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- ---------------------------------------------------------------------------------------------
-- RPC de lectura para el dashboard (SECURITY INVOKER: RLS aplica dentro)
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION public.cost_periods() RETURNS SETOF DATE
LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT DISTINCT billing_period FROM public.cost_daily_facts ORDER BY 1 DESC $$;

CREATE FUNCTION public.cost_summary(p_period DATE DEFAULT NULL) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH period AS (
        SELECT COALESCE(date_trunc('month', p_period)::date, (SELECT MAX(billing_period) FROM public.cost_daily_facts)) AS p
    ), facts AS (
        SELECT f.* FROM public.cost_daily_facts f, period WHERE f.billing_period = period.p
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

CREATE FUNCTION public.cost_daily(p_period DATE DEFAULT NULL, p_account_id VARCHAR DEFAULT NULL)
RETURNS TABLE (usage_date DATE, unblended_cost NUMERIC, net_amortized_cost NUMERIC)
LANGUAGE sql STABLE SET search_path = ''
AS $$
    SELECT f.usage_date, SUM(f.unblended_cost), SUM(f.net_amortized_cost)
    FROM public.cost_daily_facts f
    WHERE f.billing_period = COALESCE(date_trunc('month', p_period)::date,
                                      (SELECT MAX(billing_period) FROM public.cost_daily_facts))
      AND (p_account_id IS NULL OR f.account_id = p_account_id)
    GROUP BY f.usage_date ORDER BY f.usage_date
$$;

CREATE FUNCTION public.live_burn_rate(p_hours INT DEFAULT 24) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = ''
AS $$
    WITH latest AS (
        SELECT COALESCE(SUM(estimated_hourly_usd), 0) AS current_hourly
        FROM public.live_hourly_burn_rate
        WHERE snapshot_hour = (SELECT MAX(snapshot_hour) FROM public.live_hourly_burn_rate)
    ), series AS (
        SELECT snapshot_hour,
               COALESCE(SUM(estimated_hourly_usd) FILTER (WHERE status = 'estimated_live'), 0) AS estimated_hourly_usd,
               COALESCE(SUM(estimated_hourly_usd) FILTER (WHERE status = 'superseded_by_cur'), 0) AS superseded_hourly_usd
        FROM public.live_hourly_burn_rate
        WHERE snapshot_hour >= date_trunc('hour', NOW()) - make_interval(hours => LEAST(GREATEST(p_hours, 1), 744))
        GROUP BY snapshot_hour
    )
    SELECT jsonb_build_object(
        'current_hourly_usd', latest.current_hourly,
        'projected_monthly_usd', latest.current_hourly * 730,
        'series', COALESCE((SELECT jsonb_agg(s ORDER BY s.snapshot_hour) FROM series s), '[]'::jsonb)
    ) FROM latest
$$;

REVOKE EXECUTE ON FUNCTION public.cost_periods(), public.cost_summary(DATE), public.cost_daily(DATE, VARCHAR),
    public.live_burn_rate(INT) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.cost_periods(), public.cost_summary(DATE), public.cost_daily(DATE, VARCHAR),
    public.live_burn_rate(INT), public.is_finops_member(), public.is_finops_admin() TO authenticated;
