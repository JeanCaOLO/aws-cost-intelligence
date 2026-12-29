-- Una conciliación por período y por CUR: cada cuenta con su propia exportación se concilia aparte.
-- account_ids (ordenado) identifica las cuentas que trae ese CUR.
ALTER TABLE public.bill_reconciliation DROP CONSTRAINT bill_reconciliation_pkey;
ALTER TABLE public.bill_reconciliation ADD PRIMARY KEY (billing_period, account_ids);
