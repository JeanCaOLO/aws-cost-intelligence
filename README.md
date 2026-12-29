# AWS Cost Intelligence

Plataforma FinOps multicuenta: conciliación 100% contra la factura (CUR 2.0), burn rate en vivo
(EventBridge → SQS), inventario y un simulador de costos auditable. El diseño completo está en
[`aws_cost_intelligence_blueprint_t_cnico_completo.md`](aws_cost_intelligence_blueprint_t_cnico_completo.md).

## Cambios respecto al blueprint

| Blueprint | Implementación | Motivo |
| :--- | :--- | :--- |
| PostgreSQL 16 en el EC2 + Alembic | **Supabase** (Postgres + Auth), migraciones en `supabase/migrations` con RLS | Decisión del equipo: base gestionada con backups y autenticación incluidos |
| Next.js | **React + Vite + TypeScript** (SPA) con `supabase-js` | Decisión del equipo |
| FastAPI con todos los endpoints | FastAPI **solo para el simulador**; el resto se lee con `supabase-js` y funciones RPC | RLS de Supabase protege la lectura; los totales del simulador se calculan en el servidor |
| Bucket CUR en `finops-tooling` | Bucket CUR en la **cuenta de administración** con lectura para el rol del host | El export escribe en un bucket de su propia cuenta (sin depender de entrega entre cuentas); el host lo lee por el VPC Gateway Endpoint |
| Una regla EventBridge con `detail-type` + `eventName` | **Dos reglas** (llamadas API y cambios de estado EC2) | Un mismo patrón con `detail.eventName` descartaría las notificaciones de estado, que no tienen ese campo |
| Backups `pg_dump` a S3 | Backups de Supabase | La base ya no vive en el host |

## Estructura

```text
supabase/
  config.jsonc                        # proyecto Supabase CLI (signup deshabilitado: usuarios invitados)
  migrations/20261209000000_initial_schema.sql   # esquema §4 + finops_members + RLS + RPC
backend/                              # Python 3.12
  app/simulator/                      # motor + calculadores (Lambda, EC2/EBS, RDS/Aurora, S3, Networking)
  app/ingestion/cur_duckdb_etl.py     # CUR 2.0 Parquet (S3) -> cost_daily_facts + conciliación
  app/ingestion/live_sqs_worker.py    # EventBridge/SQS -> live_resource_events + burn rate + alertas
  app/ingestion/pricing_bulk_sync.py  # AWS Price List Bulk API -> pricing_catalog_cache
  app/ingestion/org_inventory_sync.py # AWS Organizations -> aws_accounts
  app/scheduler.py                    # tareas periódicas del host
  app/main.py                         # API del simulador (FastAPI, JWT de Supabase)
frontend/                             # React + Vite + TS (dashboard, costos, conciliación, simulador)
infra/
  tooling/finops-tooling-core.yaml    # bus central, SQS+DLQ, S3 endpoint, rol y host t4g.medium
  cur-export/data-export-cur2.yaml    # CUR 2.0 Parquet + bucket + rol lector de la Organization
  stacksets/finops-readonly-and-events.yaml  # rol de solo lectura + reenvío de eventos (StackSet)
  host/docker-compose.prod.yml        # simulator-api, live-worker, scheduler, frontend, túnel
```

## Modelo de acceso a datos

- **Workers** (CUR, tarifas, organización, live) escriben por la conexión directa de Postgres de
  Supabase (Session Pooler), que no pasa por RLS.
- **Usuarios** inician sesión con Supabase Auth. Solo los que están en `finops_members`
  (`viewer` o `admin`) leen datos; `anon` no tiene acceso a nada.
- **Simulador**: el frontend manda el access token de Supabase a la API; la API valida firma, `aud`,
  `iss` y expiración (JWKS o clave HS256 legacy), exige membresía y guarda el escenario con los
  totales recalculados en el servidor. El cliente puede leer y borrar sus escenarios, pero no insertarlos.

Para dar acceso a un usuario invitado (SQL editor de Supabase):

```sql
INSERT INTO public.finops_members (user_id, role)
SELECT id, 'admin' FROM auth.users WHERE email = '<correo>';
```

- `admin` ve todas las cuentas y la conciliación. `viewer` ve **solo** las cuentas de
  `finops_member_accounts` (sin ninguna asignada no ve datos). Lo aplica la RLS, no la pantalla.
- `must_change_password = TRUE` (contraseña temporal) oculta los datos hasta que el usuario la cambie.

```sql
INSERT INTO public.finops_members (user_id, role) SELECT id, 'viewer' FROM auth.users WHERE email = '<correo>';
INSERT INTO public.finops_member_accounts (user_id, account_id)
SELECT id, '<cuenta AWS>' FROM auth.users WHERE email = '<correo>';
```

## Desarrollo local

```bash
# Backend (Python 3.12)
cd backend
py -3.12 -m venv .venv && .venv/Scripts/python -m pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest          # 52 pruebas; las de integración levantan PostgreSQL 16 embebido (pgserver)
cp .env.example .env                    # completar con los datos del proyecto Supabase
.venv/Scripts/uvicorn app.main:app --reload

# Base de datos
npx supabase link --project-ref <ref>
npx supabase db push                    # aplica supabase/migrations

# Frontend
cd frontend && cp .env.example .env && npm install && npm run dev
```

Ingesta manual:

```bash
python -m app.ingestion.pricing_bulk_sync --service AWSLambda --region us-east-1
python -m app.ingestion.cur_duckdb_etl --period 2026-11                    # desde el bucket configurado
python -m app.ingestion.cur_duckdb_etl --period 2026-11 --source "C:/cur/*.parquet"
python -m app.ingestion.live_sqs_worker --once
```

### Arranque rápido con una sola cuenta (sin CUR ni StackSet)

Con credenciales de la cuenta (perfil AWS o variables de entorno) se puede poblar todo el dashboard
al instante, sin esperar las 24 h de la primera entrega del CUR 2.0:

```bash
python -m app.ingestion.cost_explorer_sync --months 6     # costos diarios (Cost Explorer, USD 0.01 por página)
python -m app.ingestion.aws_inventory_sync                # EC2, EBS, NAT, EIP, RDS/Aurora, Lambda, ELB, S3
python -m app.ingestion.live_sqs_worker --recompute       # tasa por hora a partir del último día cargado
```

- Las filas de Cost Explorer llevan `operation = 'CostExplorer'`, se reemplazan en cada carga y **nunca**
  pisan un periodo ya conciliado desde el CUR (`bill_reconciliation`): cuando llega el CUR, manda el CUR.
- Solo se cargan días cerrados (el día en curso viene incompleto).
- Con `FINOPS_DIRECT_ACCOUNT_SYNC=true` el scheduler las repite solo (costos diario, inventario cada 6 h).
- **Más cuentas:** desplegar `infra/stacksets/finops-readonly-and-events.yaml` en la cuenta nueva y agregar el
  ARN del rol a `FINOPS_DIRECT_ACCOUNT_ROLE_ARNS` (con su `FINOPS_MEMBER_ROLE_EXTERNAL_ID`). El histórico se
  carga una vez con `--role-arn`. El CUR de una cuenta no toca los costos de las que no trae.
- Asignación por proyecto con la etiqueta de costos `FINOPS_COST_EXPLORER_PROJECT_TAG_KEY` (por defecto
  `Project`; tiene que estar activada como *cost allocation tag* en la cuenta de administración). AWS solo
  asigna desde que la etiqueta existe en el recurso y está activa; lo demás queda *sin proyecto*.
- La conciliación se llena con el CUR.
- Para crear la exportación CUR 2.0 con un usuario de despliegue, adjuntarle
  `infra/iam/data-exports-deployer-policy.json`.
- CUR 2.0 de una sola cuenta: `aws cloudformation deploy --stack-name finops-cur2-export
  --template-file infra/cur-export/data-export-cur2.yaml --region us-east-1` sin parámetros (modo
  independiente). Luego `FINOPS_CUR_BUCKET=finops-cur2-<cuenta>`; el ETL responde `no_data_yet` hasta la
  primera entrega (hasta 24 h) y desde entonces el CUR reemplaza a Cost Explorer en esos periodos.
- **CUR de otra cuenta:** la misma plantilla en esa cuenta con `FinOpsToolingAccountId=<finops-tooling>` y
  `CreateOrgReaderRole=false`; luego agregar `finops-cur2-<cuenta>` a `FINOPS_MEMBER_CUR_BUCKETS`. Cada CUR
  se concilia aparte y solo desde el mes en que se activó; dos CUR no deben traer la misma cuenta.
- Al actualizar `finops-tooling`, revisar antes el *change set*: una imagen de Amazon Linux más nueva
  reemplaza el host. Para evitarlo, `AmiId=/finops/host-ami` (parámetro SSM con la imagen en uso); para
  actualizar la imagen a propósito, cambiar ese parámetro.

## Despliegue en AWS (orden)

1. **finops-tooling** (us-east-1): `infra/tooling/finops-tooling-core.yaml`. Crea `FinOpsPlatformHostRole`,
   que los otros dos stacks referencian.
2. **Cuenta de administración** (us-east-1): `infra/cur-export/data-export-cur2.yaml`. Sus salidas
   son `FINOPS_CUR_BUCKET`, `FINOPS_CUR_PREFIX` y `FINOPS_ORG_READER_ROLE_ARN`.
3. **StackSet** `SERVICE_MANAGED` con `infra/stacksets/finops-readonly-and-events.yaml` en todas las
   regiones en uso: `CreateGlobalResources=true` solo en la región principal. Las reglas de llamadas API
   necesitan un trail de CloudTrail con management events.
4. En el host (SSM Session Manager): clonar el repo en `/opt/finops`, crear `backend/.env` e
   `infra/host/.env` y ejecutar `docker compose -f infra/host/docker-compose.prod.yml --env-file infra/host/.env up -d --build`.

### Despliegue actual (cuenta 758837481569, una sola cuenta)

Link: **https://d1omnyzdds7bdv.cloudfront.net** — stack `finops-tooling` (us-east-1) con
`PublicAccess=cloudfront`: CloudFront → VPC origin → nginx del host (puerto 80), que reenvía `/api/` a la
API. El host no admite conexiones directas desde internet: solo el SG de servicio de CloudFront
(`VpcOriginServiceSgId`, que CloudFront crea con el VPC origin; en el primer despliegue se usa la prefix
list origin-facing y luego se redespliega con el ID del SG).

```bash
aws cloudformation deploy --region us-east-1 --stack-name finops-tooling \
  --template-file infra/tooling/finops-tooling-core.yaml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides AwsOrganizationId=o-g9uek28adv ManagementAccountId=758837481569 \
    VpcId=vpc-0341b203e61875261 SubnetId=subnet-05a9b17222f5961f2 RouteTableIds=rtb-088dc6f26d5a63602 \
    PublicAccess=cloudfront EnableDirectAccountSync=true VpcOriginServiceSgId=sg-0eb3a524a9d016cf9
```

Nueva versión: los `.env` viven en SSM (`/finops/backend-env`, `/finops/host-env`, SecureString) y el
código se sube como `git archive` al bucket `finops-deploy-<cuenta>`; luego, por SSM Run Command en el
host, `infra/host/deploy-release.sh s3://finops-deploy-<cuenta>/releases/<sha>.tar.gz`.
En `/finops/host-env`: `VITE_SIMULATOR_API_URL=/api/v1` y `FRONTEND_PUBLISH=0.0.0.0:80`.

## Estado del roadmap

| Semanas | Alcance | Estado |
| :--- | :--- | :--- |
| 1–2 | Fundación AWS e IAM, CUR 2.0, esquema de base de datos | Plantillas y migración listas; falta desplegarlas |
| 3–4 | Pipeline DuckDB, conciliación, dashboard contable | ETL y conciliación con pruebas; dashboard en `frontend/` |
| 5–6 | Price List API, 5 calculadores, escenarios | Hecho; el traductor de *business drivers* está pendiente |
| 7–8 | Capa live, alertas, optimización, producción | Worker live, burn rate y alertas hechos; pendientes: colector Resource Explorer / Compute Optimizer y reglas de desperdicio |
