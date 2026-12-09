# AWS Cost Intelligence — Propuesta Integral y Blueprint Técnico

Plataforma **FinOps multicuenta** diseñada para ofrecer control financiero contable (conciliado al 100% con la factura), inventario tecnológico unificado, monitoreo de **burn rate en tiempo casi real** y un **simulador auditable de costos** antes de desplegar nueva infraestructura en AWS.

---

## 1. Resumen Ejecutivo y Decisiones de Diseño

La plataforma responde tres preguntas críticas para la operación en la nube:
1. **¿Cuánto estoy gastando hoy y al cierre del mes?** (combinando monitoreo en vivo + conciliación contable exacta).
2. **¿Por qué y dónde se genera cada dólar?** (inventario vivo, cuentas, proyectos, etiquetas, desperdicio y cargos compartidos o sin ID de recurso).
3. **¿Cuánto me costará construir o escalar X arquitectura antes de crearla?** (fórmulas auditables alimentadas por tarifas oficiales de AWS).

### Decisiones Arquitectónicas Confirmadas

| Dimensión | Decisión | Impacto clave |
| :--- | :--- | :--- |
| **Estructura de cuentas** | Todas las cuentas pertenecen a una misma **AWS Organization** | Un único punto de facturación consolidada (**CUR 2.0**) y despliegue automático de permisos vía **CloudFormation StackSets**. |
| **Cobertura Fase 1** | **Conciliación total (100% factura) + Simulador en servicios Core** | Nunca quedan cargos ocultos fuera del sistema (impuestos, Support, créditos, red); el simulador arranca con precisión en Lambda, EC2/EBS, RDS/Aurora, S3 y Networking. |
| **Alojamiento** | **Máxima seguridad al menor costo operativo** | Cuenta miembro dedicada (`finops-tooling`) dentro de la misma Organization con nodo ARM (`t4g.medium`), Docker Compose, DuckDB embebido y VPC S3 Endpoint (~$19–$29 USD/mes). |
| **Visibilidad en vivo** | **Enfoque híbrido (EventBridge Live + CUR 2.0 Oficial)** | Detecta recursos nuevos y calcula el *burn rate* por hora en 1–5 minutos; sustituye los estimados automáticamente cuando llega el corte oficial de CUR 2.0. |

---

## 2. Arquitectura Híbrida (Contable + Live) y Costo Operativo

### Separación de cuatro capas conceptuales
*   **Inventario vivo:** qué recursos existen y están encendidos ahora mismo.
*   **Burn rate en vivo (hoy):** estimación horaria en curso a partir de eventos de ciclo de vida y tarifas locales.
*   **Facturación oficial conciliada:** qué actividades generaron cargos reales, incluso por recursos ya eliminados, impuestos, AWS Support, Marketplace, créditos y Savings Plans.
*   **Simulación:** proyección auditable de arquitecturas nuevas o cambios sobre infraestructura existente.

### Latencia real por fuente de AWS

| Capa de información | Fuente AWS | Latencia real | Exactitud / Rol |
| :--- | :--- | :--- | :--- |
| **Recursos encendidos y cambios** | EventBridge (CloudTrail) + SQS | **1 – 5 minutos** | Tiempo real; dispara recálculo de *burn rate* y alertas de picos. |
| **Uso reciente en servicios core** | CloudWatch (`GetMetricData` selectivo) | **15 – 30 minutos** | Consumo operativo (CPU, ACUs, GB, invocaciones) para afinar el estimado diario. |
| **Factura oficial 100% conciliada** | AWS Data Exports (**CUR 2.0 Parquet**) | **8 – 24 horas** | **100% exacta**; reemplaza estimaciones *live* y concilia contra factura. |
| **Catálogo de tarifas** | AWS Price List Bulk API | **Semanal** | Tarifas públicas regionales cacheadas localmente sin costo. |

### Topología de alojamiento económico y seguro (`us-east-1`)

| Componente | Ubicación | Función | Costo mensual estimado |
| :--- | :--- | :--- | :--- |
| **AWS Data Exports (CUR 2.0)** | Management Account | Exportación horaria en Parquet con `Resource IDs` y `Split Cost Allocation Data`. | $0.00 |
| **Bucket S3 (Data Lake CUR)** | Cuenta `finops-tooling` | Histórico crudo Parquet y snapshots de precios. | ~$0.50 – $1.50 |
| **VPC Gateway Endpoint (S3)** | Cuenta `finops-tooling` | Lectura privada de S3 sin internet ni NAT Gateway. | $0.00 |
| **EventBridge Bus + Cola SQS** | Cuenta `finops-tooling` | Recepción centralizada de eventos de ciclo de vida desde todas las cuentas miembro. | ~$0.01 |
| **EC2 `t4g.medium` (ARM, 4 GB RAM)** | Cuenta `finops-tooling` | Docker Compose: **Next.js**, **FastAPI**, **Worker (DuckDB + Boto3)** y **PostgreSQL 16**. | ~$24.50 (~$15.50 con SP 1 año) |
| **EBS `gp3` (40 GB) + Backups S3** | Cuenta `finops-tooling` | Persistencia de PostgreSQL y respaldos diarios cifrados (`pg_dump`). | ~$3.50 |
| **Acceso privado (Tailscale / CF Tunnel)** | Cuenta `finops-tooling` | Acceso HTTPS Zero-Trust sin puertos públicos ni IPv4 elástica ($3.65/mes). | $0.00 |
| **Total operativo de la plataforma** | | **Self-hosted FinOps completo** | **~$19 – $29 USD / mes** |

> **Regla de control de auto-costo:** La propia plataforma monitorea la cuenta `finops-tooling` y limita las consultas a CloudWatch (`$0.01` por cada 1,000 métricas) únicamente a los 3–5 servicios de mayor gasto en intervalos de 15–30 minutos.

---

## 3. Diseño de la Capa Live (EventBridge + Burn Rate por Hora)

Para protegerte de incidentes costosos sin esperar 24 horas al corte de CUR 2.0:

1.  **Bus central en `finops-tooling`:** Se crea un EventBridge Event Bus (`finops-live-events-bus`) con política de recurso restringida a `aws:PrincipalOrgID = o-xxxxxxxxxx`.
2.  **Reglas multicuenta vía StackSet:** Cada cuenta miembro reenvía al bus central únicamente eventos de creación, cambio de estado o escalado (`EC2 Instance State-change`, `RunInstances`, `TerminateInstances`, `CreateDBInstance`, `ModifyDBCluster`, `CreateNatGateway`, `CreateVolume`).
3.  **Consumo pull vía SQS (sin puertos abiertos):** El bus enruta los eventos a una cola SQS en `finops-tooling`. El worker en `t4g.medium` hace *long-polling* sobre SQS.
4.  **Cálculo de impacto horario:** Al llegar un evento, el worker consulta `pricing_catalog_cache`, calcula el delta horario ($\Delta C_{\text{hora}}$) y el impacto proyectado a 30 días ($\Delta C_{\text{mes}} = \Delta C_{\text{hora}} \times 730$), actualiza `live_resource_events` y `live_hourly_burn_rate`, y dispara alerta inmediata (Slack/Teams/Email) si supera el umbral configurado (ej. $+\$200/\text{mes}$ o $+20\%$ sobre el *burn rate* promedio).
5.  **Sustitución contable automática:** Cuando llega el corte oficial de CUR 2.0, los registros correspondientes en `live_hourly_burn_rate` cambian a estado `superseded_by_cur` y el dashboard muestra la cifra certificada.

---

## 4. Esquema Completo de Base de Datos (PostgreSQL 16)

```sql
-- 1. Cuentas de la AWS Organization
CREATE TABLE aws_accounts (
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
CREATE TABLE resources_inventory (
    id                  BIGSERIAL PRIMARY KEY,
    account_id          VARCHAR(12) REFERENCES aws_accounts(account_id),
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
CREATE INDEX idx_res_lookup ON resources_inventory (account_id, service_code, resource_id);
CREATE INDEX idx_res_tags ON resources_inventory USING GIN (tags);

-- 3. Hechos diarios oficiales de costos (100% de la factura CUR 2.0)
CREATE TABLE cost_daily_facts (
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
CREATE INDEX idx_cost_period_acc ON cost_daily_facts (billing_period, usage_date, account_id);
CREATE INDEX idx_cost_service ON cost_daily_facts (billing_period, service_code);
CREATE INDEX idx_cost_tags ON cost_daily_facts USING GIN (tags);

-- 4. Control de conciliación 100% (CUR Parquet vs PostgreSQL)
CREATE TABLE bill_reconciliation (
    billing_period          DATE PRIMARY KEY,
    cur_assembly_id         VARCHAR(64) NOT NULL,
    cur_row_count           BIGINT NOT NULL,
    cur_total_unblended     NUMERIC(18, 6) NOT NULL,
    db_total_unblended      NUMERIC(18, 6) NOT NULL,
    variance_amount         NUMERIC(18, 6) GENERATED ALWAYS AS (cur_total_unblended - db_total_unblended) STORED,
    cur_total_net_amortized NUMERIC(18, 6) NOT NULL,
    status                  VARCHAR(24) NOT NULL, -- reconciled | mismatch
    reconciled_at           TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Capa Live: Eventos de infraestructura en tiempo real (EventBridge -> SQS)
CREATE TABLE live_resource_events (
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
CREATE INDEX idx_live_events_time ON live_resource_events (event_time DESC, account_id);

-- 6. Capa Live: Serie horaria de Burn Rate estimado hasta llegada de CUR 2.0
CREATE TABLE live_hourly_burn_rate (
    snapshot_hour         TIMESTAMPTZ NOT NULL,
    account_id            VARCHAR(12) NOT NULL,
    service_code          VARCHAR(64) NOT NULL,
    estimated_hourly_usd  NUMERIC(14, 6) NOT NULL DEFAULT 0,
    status                VARCHAR(24) NOT NULL DEFAULT 'estimated_live', -- estimated_live | superseded_by_cur
    alert_triggered       BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (snapshot_hour, account_id, service_code)
);

-- 7. Caché local de AWS Price List Bulk API
CREATE TABLE pricing_catalog_cache (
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
CREATE INDEX idx_pricing_lookup ON pricing_catalog_cache (service_code, region, product_family);
CREATE INDEX idx_pricing_attrs ON pricing_catalog_cache USING GIN (attributes);

-- 8. Escenarios y trazabilidad del simulador
CREATE TABLE simulation_scenarios (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                VARCHAR(160) NOT NULL,
    description         TEXT,
    target_region       VARCHAR(32) NOT NULL DEFAULT 'us-east-1',
    business_drivers    JSONB NOT NULL DEFAULT '{}',
    discount_profile    JSONB NOT NULL DEFAULT '{"savings_plan_pct": 0, "edp_pct": 0, "free_tier": false}',
    total_monthly_usd   NUMERIC(18, 4) NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ DEFAULT NOW(),
    updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE simulation_items (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scenario_id         UUID REFERENCES simulation_scenarios(id) ON DELETE CASCADE,
    service_code        VARCHAR(64) NOT NULL,
    component_name      VARCHAR(128) NOT NULL,
    inputs              JSONB NOT NULL,
    formula_trace       JSONB NOT NULL,
    monthly_cost_usd    NUMERIC(18, 4) NOT NULL
);
```

---

## 5. Seguridad IAM y Template CloudFormation StackSet

Desplegar como **StackSet (`SERVICE_MANAGED`)** en toda la AWS Organization. Incluye el rol de solo lectura + la regla de reenvío de eventos en vivo hacia el bus central de `finops-tooling`.

```yaml
AWSTemplateFormatVersion: "2010-09-09"
Description: "Rol FinOps ReadOnly + Reenvio EventBridge Live para AWS Cost Intelligence"

Parameters:
  FinOpsToolingAccountId:
    Type: String
  AwsOrganizationId:
    Type: String
  ExternalId:
    Type: String
    NoEcho: true
  CentralEventBusArn:
    Type: String
    Description: "ARN del bus finops-live-events-bus en finops-tooling"

Resources:
  FinOpsReadOnlyRole:
    Type: AWS::IAM::Role
    Properties:
      RoleName: FinOpsCostIntelligenceReadOnlyRole
      MaxSessionDuration: 3600
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal:
              AWS: !Sub "arn:aws:iam::${FinOpsToolingAccountId}:role/FinOpsPlatformHostRole"
            Action: "sts:AssumeRole"
            Condition:
              StringEquals:
                "sts:ExternalId": !Ref ExternalId
                "aws:PrincipalOrgID": !Ref AwsOrganizationId
      Policies:
        - PolicyName: FinOpsInventoryAndMetricsReadOnly
          PolicyDocument:
            Version: "2012-10-17"
            Statement:
              - Sid: InventoryAndUtilization
                Effect: Allow
                Action:
                  - "resource-explorer-2:Search"
                  - "resource-explorer-2:ListIndexes"
                  - "resource-explorer-2:ListViews"
                  - "tag:GetResources"
                  - "ec2:DescribeInstances"
                  - "ec2:DescribeVolumes"
                  - "ec2:DescribeAddresses"
                  - "ec2:DescribeNatGateways"
                  - "rds:DescribeDBInstances"
                  - "rds:DescribeDBClusters"
                  - "lambda:ListFunctions"
                  - "s3:ListAllMyBuckets"
                  - "s3:GetBucketLocation"
                  - "cloudwatch:GetMetricData"
                  - "compute-optimizer:Get*"
                Resource: "*"
              - Sid: ExplicitDenyBusinessDataRead
                Effect: Deny
                Action:
                  - "s3:GetObject"
                  - "secretsmanager:GetSecretValue"
                  - "ssm:GetParameter*"
                  - "kms:Decrypt"
                Resource: "*"

  EventBridgeForwardRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: "2012-10-17"
        Statement:
          - Effect: Allow
            Principal:
              Service: events.amazonaws.com
            Action: "sts:AssumeRole"
      Policies:
        - PolicyName: PutEventsToCentralFinOpsBus
          PolicyDocument:
            Version: "2012-10-17"
            Statement:
              - Effect: Allow
                Action: "events:PutEvents"
                Resource: !Ref CentralEventBusArn

  LiveLifecycleForwardRule:
    Type: AWS::Events::Rule
    Properties:
      Name: FinOpsLiveLifecycleForwardRule
      Description: "Reenvia cambios de recursos EC2, RDS y NAT al bus central FinOps"
      EventPattern:
        source:
          - "aws.ec2"
          - "aws.rds"
        detail-type:
          - "EC2 Instance State-change Notification"
          - "RDS DB Instance Event"
          - "AWS API Call via CloudTrail"
        detail:
          eventName:
            - "RunInstances"
            - "TerminateInstances"
            - "CreateDBInstance"
            - "ModifyDBInstance"
            - "ModifyDBCluster"
            - "CreateNatGateway"
            - "DeleteNatGateway"
            - "CreateVolume"
      Targets:
        - Arn: !Ref CentralEventBusArn
          Id: CentralFinOpsBusTarget
          RoleArn: !GetAtt EventBridgeForwardRole.Arn
```

---

## 6. Pipeline de Ingesta y Conciliación 100% (Python + DuckDB)

Lee CUR 2.0 Parquet directo desde S3, garantiza varianza $\le \$0.01$ contra la factura oficial y marca los snapshots *live* del mismo período como sustituidos por datos oficiales.

```python
import duckdb
import psycopg
from decimal import Decimal
from datetime import date

def ingest_cur_billing_period(
    s3_parquet_glob: str,
    billing_period: date,
    assembly_id: str,
    pg_dsn: str,
) -> dict:
    con = duckdb.connect(":memory:")
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("CREATE SECRET aws_creds (TYPE S3, PROVIDER CREDENTIAL_CHAIN);")

    cur_totals = con.execute(f"""
        SELECT
            COUNT(*) AS row_count,
            COALESCE(SUM(line_item_unblended_cost), 0) AS total_unblended,
            COALESCE(SUM(
                CASE line_item_line_item_type
                    WHEN 'SavingsPlanCoveredUsage' THEN COALESCE(savings_plan_net_savings_plan_effective_cost, savings_plan_savings_plan_effective_cost, 0)
                    WHEN 'DiscountedUsage' THEN COALESCE(reservation_net_effective_cost, reservation_effective_cost, 0)
                    WHEN 'SavingsPlanRecurringFee' THEN 0
                    WHEN 'RIFee' THEN 0
                    ELSE COALESCE(line_item_net_unblended_cost, line_item_unblended_cost, 0)
                END
            ), 0) AS total_net_amortized,
            MAX(line_item_usage_end_date) AS max_official_ts
        FROM read_parquet('{s3_parquet_glob}')
    """).fetchone()

    aggregated_rows = con.execute(f"""
        SELECT
            CAST(line_item_usage_start_date AS DATE) AS usage_date,
            line_item_usage_account_id AS account_id,
            COALESCE(NULLIF(product_region_code, ''), 'global') AS region,
            COALESCE(NULLIF(line_item_product_code, ''), 'Other') AS service_code,
            COALESCE(line_item_usage_type, 'N/A') AS usage_type,
            COALESCE(line_item_operation, 'N/A') AS operation,
            NULLIF(line_item_resource_id, '') AS resource_id,
            line_item_line_item_type AS line_item_type,
            SUM(COALESCE(line_item_usage_amount, 0)) AS usage_amount,
            MAX(pricing_unit) AS pricing_unit,
            SUM(COALESCE(line_item_unblended_cost, 0)) AS unblended_cost,
            SUM(
                CASE line_item_line_item_type
                    WHEN 'SavingsPlanCoveredUsage' THEN COALESCE(savings_plan_net_savings_plan_effective_cost, savings_plan_savings_plan_effective_cost, 0)
                    WHEN 'DiscountedUsage' THEN COALESCE(reservation_net_effective_cost, reservation_effective_cost, 0)
                    WHEN 'SavingsPlanRecurringFee' THEN 0
                    WHEN 'RIFee' THEN 0
                    ELSE COALESCE(line_item_net_unblended_cost, line_item_unblended_cost, 0)
                END
            ) AS net_amortized_cost,
            CASE WHEN NULLIF(line_item_resource_id, '') IS NOT NULL THEN 'direct' ELSE 'unallocated' END AS allocation_method,
            COALESCE(CAST(to_json(resource_tags) AS VARCHAR), '{{}}') AS tags_json
        FROM read_parquet('{s3_parquet_glob}')
        GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 13, 14
    """).fetchall()

    with psycopg.connect(pg_dsn) as pg:
        with pg.cursor() as cur:
            cur.execute("DELETE FROM cost_daily_facts WHERE billing_period = %s", (billing_period,))
            cur.executemany("""
                INSERT INTO cost_daily_facts (
                    billing_period, usage_date, account_id, region, service_code,
                    usage_type, operation, resource_id, line_item_type, usage_amount,
                    pricing_unit, unblended_cost, net_amortized_cost, allocation_method, tags
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            """, [(billing_period, *row) for row in aggregated_rows])

            cur.execute("SELECT COALESCE(SUM(unblended_cost), 0) FROM cost_daily_facts WHERE billing_period = %s", (billing_period,))
            db_total_unblended = Decimal(str(cur.fetchone()[0]))
            cur_total_unblended = Decimal(str(cur_totals[1]))
            status = "reconciled" if abs(cur_total_unblended - db_total_unblended) <= Decimal("0.01") else "mismatch"

            cur.execute("""
                INSERT INTO bill_reconciliation (
                    billing_period, cur_assembly_id, cur_row_count,
                    cur_total_unblended, db_total_unblended, cur_total_net_amortized, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (billing_period) DO UPDATE SET
                    cur_assembly_id = EXCLUDED.cur_assembly_id,
                    cur_row_count = EXCLUDED.cur_row_count,
                    cur_total_unblended = EXCLUDED.cur_total_unblended,
                    db_total_unblended = EXCLUDED.db_total_unblended,
                    cur_total_net_amortized = EXCLUDED.cur_total_net_amortized,
                    status = EXCLUDED.status,
                    reconciled_at = NOW()
            """, (billing_period, assembly_id, cur_totals[0], cur_total_unblended, db_total_unblended, Decimal(str(cur_totals[2])), status))

            # Reemplaza estimaciones live cubiertas por el nuevo corte oficial
            if cur_totals[3] is not None:
                cur.execute("""
                    UPDATE live_hourly_burn_rate
                    SET status = 'superseded_by_cur'
                    WHERE snapshot_hour <= %s AND status = 'estimated_live'
                """, (cur_totals[3],))
        pg.commit()

    return {"billing_period": str(billing_period), "status": status, "cur_total_unblended": float(cur_total_unblended)}
```

---

## 7. Motor de Fórmulas del Simulador y AWS Price List Bulk API

### Fórmula general de estimación

$$C_{\text{mensual}} = \sum_{i=1}^{n} \left(Q_i \times P_i\right) + C_{\text{fijos}} - D$$

$$\text{BurnRate}_{\text{hora}} = \frac{C_{\text{mensual}}}{730}$$

### Ecuaciones exactas de los 5 servicios Core

1.  **AWS Lambda (x86 o ARM/Graviton):**
    $$C_{\text{Lambda}} = \left[\max(0, N_{\text{req}} - F_{\text{req}}) \cdot P_{\text{req}} + \max\left(0, N_{\text{req}} \cdot \frac{M_{\text{MB}}}{1024} \cdot \frac{T_{\text{ms}}}{1000} - F_{\text{GB-s}}\right) \cdot P_{\text{GB-s}}\right] \cdot (1 - d_{\text{SP}})$$
2.  **Amazon EC2 + EBS + IPv4:**
    $$C_{\text{EC2}} = \left(N_{\text{inst}} \cdot H_{\text{mes}} \cdot P_{\text{hora}} \cdot (1 - d_{\text{SP}})\right) + \left(V_{\text{GB}} \cdot P_{\text{EBS}} + \max(0, \text{IOPS} - 3000) \cdot P_{\text{IOPS}}\right) + \left(N_{\text{IPv4}} \cdot H_{\text{mes}} \cdot P_{\text{IPv4}}\right)$$
3.  **Amazon RDS / Aurora (Provisioned o Serverless v2):**
    *   *Provisioned:* $C_{\text{DB}} = N_{\text{nodos}} \cdot H_{\text{mes}} \cdot P_{\text{inst}} + S_{\text{GB}} \cdot P_{\text{storage}} + \text{IO}_{\text{M}} \cdot P_{\text{IO}} + \max(0, B_{\text{GB}} - S_{\text{GB}}) \cdot P_{\text{backup}}$
    *   *Serverless v2:* $C_{\text{AuroraV2}} = \text{ACU}_{\text{prom}} \cdot H_{\text{mes}} \cdot P_{\text{ACU-h}} + S_{\text{GB}} \cdot P_{\text{storage}} + \text{IO}_{\text{M}} \cdot P_{\text{IO}}$
4.  **Amazon S3:**
    $$C_{\text{S3}} = \sum_{c} \left(S_{c,\text{GB}} \cdot P_{c,\text{GB}}\right) + \frac{R_{\text{PUT}}}{1000} \cdot P_{\text{PUT}} + \frac{R_{\text{GET}}}{1000} \cdot P_{\text{GET}}$$
5.  **Networking (NAT Gateway + Egress escalonado + Cross-AZ):**
    $$C_{\text{Net}} = \left(N_{\text{NAT}} \cdot H_{\text{mes}} \cdot P_{\text{NAT-h}} + D_{\text{NAT-GB}} \cdot P_{\text{NAT-GB}}\right) + \sum_{k} \left(D_{\text{egress},k} \cdot P_{\text{tier},k}\right) + \left(D_{\text{crossAZ}} \cdot 2 \cdot P_{\text{AZ}}\right)$$

### Sincronización de tarifas
*   Endpoint gratuito por servicio y región: `https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/{serviceCode}/current/{region}/index.json`
*   Códigos Fase 1: `AmazonEC2`, `AmazonRDS`, `AWSLambda`, `AmazonS3`, `AWSDataTransfer`, `AmazonVPC`.
*   Descuentos privados (Savings Plans, EDP, créditos) modelados en `discount_profile` a partir de tasas efectivas extraídas del CUR 2.0 propio.

---

## 8. Estructura del Repositorio y Plan de 8 Semanas

```text
aws-cost-intelligence/
├── infra/
│   ├── stacksets/finops-readonly-and-events.yaml
│   ├── cur-export/data-export-cur2.yaml
│   └── host/docker-compose.prod.yml
├── backend/app/
│   ├── api/v1/                 # /costs, /live, /inventory, /reconciliation, /simulator
│   ├── ingestion/
│   │   ├── cur_duckdb_etl.py   # S3 Parquet -> PostgreSQL + conciliación
│   │   ├── live_sqs_worker.py  # EventBridge/SQS -> burn rate por hora + alertas
│   │   ├── org_inventory_sync.py
│   │   └── pricing_bulk_sync.py
│   ├── simulator/
│   │   ├── engine.py
│   │   └── calculators/        # ec2.py, rds_aurora.py, lambda_fn.py, s3.py, networking.py
│   └── optimization/rules.py
└── frontend/src/app/           # dashboard, accounts, costs, simulator, optimization
```

### Roadmap de Implementación

*   **Semanas 1 – 2 (Fundación AWS e IAM):** Crear cuenta `finops-tooling`, VPC S3 Endpoint, desplegar StackSet en la Organization, activar CUR 2.0 en Parquet desde el día 1 y levantar PostgreSQL 16 + Alembic.
*   **Semanas 3 – 4 (Conciliación 100% y Dashboard Contable):** Pipeline DuckDB sobre S3, semáforo `bill_reconciliation`, vistas `unblended` vs `net_amortized`, desglose por cuenta/proyecto/tags y cargos sin ID de recurso.
*   **Semanas 5 – 6 (Simulador y AWS Pricing API):** Sincronizador de AWS Price List Bulk API, los 5 calculadores core con traza auditable, traductor de *business drivers* (10k vs 100k usuarios) y guardado de escenarios.
*   **Semanas 7 – 8 (Capa Live, Optimización y Producción):** Bus EventBridge central + SQS + cálculo de *burn rate* por hora, alertas de picos, colector Resource Explorer/Compute Optimizer, reglas de desperdicio (EBS huérfanos, EC2 ociosas, NAT costosos) y despliegue en `t4g.medium` con acceso privado.