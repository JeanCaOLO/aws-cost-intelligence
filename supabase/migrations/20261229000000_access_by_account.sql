-- Acceso por cuenta AWS (consola).
--   * admin  -> ve todas las cuentas y la conciliación de la factura.
--   * viewer -> ve solo las cuentas asignadas en finops_member_accounts (sin asignación no ve ninguna).
-- El filtro vive en la RLS: aplica igual a las tablas y a las RPC (SECURITY INVOKER).
-- must_change_password: con contraseña temporal no se ve ningún dato hasta cambiarla.

ALTER TABLE public.finops_members ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE public.finops_member_accounts (
    user_id     UUID NOT NULL REFERENCES public.finops_members(user_id) ON DELETE CASCADE,
    account_id  VARCHAR(12) NOT NULL REFERENCES public.aws_accounts(account_id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, account_id)
);
ALTER TABLE public.finops_member_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finops_member_accounts FROM anon;
CREATE POLICY read_self_or_admin ON public.finops_member_accounts FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_finops_admin()));

-- Con la contraseña temporal sin cambiar, el usuario es miembro pero no lee datos.
CREATE FUNCTION public.has_finops_data_access() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.finops_members WHERE user_id = auth.uid() AND NOT must_change_password) $$;

CREATE FUNCTION public.sees_all_finops_accounts() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.finops_members
                     WHERE user_id = auth.uid() AND role = 'admin' AND NOT must_change_password) $$;

CREATE FUNCTION public.my_finops_accounts() RETURNS VARCHAR[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT COALESCE(array_agg(a.account_id), '{}'::varchar[])
      FROM public.finops_member_accounts a JOIN public.finops_members m ON m.user_id = a.user_id
      WHERE a.user_id = auth.uid() AND NOT m.must_change_password $$;

REVOKE EXECUTE ON FUNCTION public.has_finops_data_access(), public.sees_all_finops_accounts(),
    public.my_finops_accounts() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.has_finops_data_access(), public.sees_all_finops_accounts(),
    public.my_finops_accounts() TO authenticated;

-- Tablas con cuenta: (SELECT f()) se evalúa una sola vez por consulta.
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['aws_accounts', 'resources_inventory', 'cost_daily_facts',
                             'live_resource_events', 'live_hourly_burn_rate'] LOOP
        EXECUTE format('DROP POLICY members_read ON public.%I', t);
        EXECUTE format('CREATE POLICY account_read ON public.%I FOR SELECT TO authenticated USING (
            (SELECT public.sees_all_finops_accounts())
            OR account_id = ANY ((SELECT public.my_finops_accounts())::varchar[]))', t);
    END LOOP;
END $$;

-- La conciliación es el total de la factura, sin cuenta: solo admin.
DROP POLICY members_read ON public.bill_reconciliation;
CREATE POLICY admin_read ON public.bill_reconciliation FOR SELECT TO authenticated
    USING ((SELECT public.sees_all_finops_accounts()));

-- Las tarifas son públicas de AWS; los escenarios los ve su autor o un admin.
DROP POLICY members_read ON public.pricing_catalog_cache;
CREATE POLICY members_read ON public.pricing_catalog_cache FOR SELECT TO authenticated
    USING ((SELECT public.has_finops_data_access()));
DROP POLICY members_read ON public.simulation_scenarios;
CREATE POLICY owner_or_admin_read ON public.simulation_scenarios FOR SELECT TO authenticated
    USING ((SELECT public.sees_all_finops_accounts())
           OR (created_by = (SELECT auth.uid()) AND (SELECT public.has_finops_data_access())));
DROP POLICY members_read ON public.simulation_items;
CREATE POLICY owner_or_admin_read ON public.simulation_items FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.simulation_scenarios s WHERE s.id = scenario_id));

-- Al cambiar la contraseña en Supabase Auth se levanta el bloqueo.
CREATE FUNCTION public.clear_must_change_password() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    UPDATE public.finops_members SET must_change_password = FALSE WHERE user_id = NEW.id AND must_change_password;
    RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.clear_must_change_password() FROM anon, authenticated, public;
CREATE TRIGGER finops_password_changed AFTER UPDATE OF encrypted_password ON auth.users
    FOR EACH ROW WHEN (OLD.encrypted_password IS DISTINCT FROM NEW.encrypted_password)
    EXECUTE FUNCTION public.clear_must_change_password();
