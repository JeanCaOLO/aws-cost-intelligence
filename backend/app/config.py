"""Configuración central leída de variables de entorno (prefijo FINOPS_)."""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FINOPS_", env_file=".env", extra="ignore")

    # Postgres de Supabase (driver psycopg 3). En EC2 usar el Session Pooler (IPv4), p. ej.
    # postgresql+psycopg://postgres.<ref>:<password>@aws-0-us-east-1.pooler.supabase.com:5432/postgres
    database_url: str = "postgresql+psycopg://postgres:postgres@127.0.0.1:54322/postgres"

    # Supabase Auth: el simulador valida el access token del usuario.
    # Con claves de firma asimétricas basta supabase_url (JWKS); con la clave legacy, supabase_jwt_secret.
    supabase_url: str = "http://127.0.0.1:54321"
    supabase_jwt_secret: str = ""

    aws_region: str = "us-east-1"

    # CUR 2.0 (Data Exports) en el bucket del Data Lake de finops-tooling
    cur_bucket: str = ""
    # Buckets CUR de otras cuentas con exportación propia (separados por comas; mismo cur_prefix). Cada
    # bucket concede la lectura al rol del host. No repetir cuentas que ya traiga otro CUR.
    member_cur_buckets: str = ""
    # true = el scheduler carga costos (Cost Explorer) e inventario de la cuenta de sus propias
    # credenciales. Útil para arrancar con una sola cuenta (sandbox) antes de tener CUR y StackSet.
    direct_account_sync: bool = False
    # Otras cuentas que se cargan igual (ARN de roles de solo lectura separados por comas). El host
    # asume cada rol con member_role_external_id.
    direct_account_role_arns: str = ""
    cur_prefix: str = "cur2/finops-cur2"
    # Etiqueta de costo (CUR 2.0: user_<tag>) que asigna cada línea a un proyecto
    project_tag_key: str = "user_project"
    # Etiqueta de asignación de costos (activa en la cuenta de administración) para Cost Explorer.
    # Vacío = no asignar por proyecto.
    cost_explorer_project_tag_key: str = "Project"

    # Capa live
    live_queue_url: str = ""
    live_alert_monthly_threshold_usd: float = 200.0
    live_alert_pct_threshold: float = 20.0
    # Webhook entrante (Slack o compatible con {"text": ...}) para alertas
    alert_webhook_url: str = ""

    # Acceso cross-account (rol desplegado por StackSet)
    member_role_name: str = "FinOpsCostIntelligenceReadOnlyRole"
    member_role_external_id: str = ""
    # Rol en la cuenta de administración con organizations:ListAccounts (vacío = credenciales locales)
    org_reader_role_arn: str = ""

    # Tarifas: servicios y regiones sincronizados desde la Price List Bulk API
    pricing_services: str = "AmazonEC2,AmazonRDS,AWSLambda,AmazonS3,AWSDataTransfer,AmazonVPC"
    pricing_regions: str = "us-east-1"

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def direct_role_arns(self) -> list[str]:
        return [x.strip() for x in self.direct_account_role_arns.split(",") if x.strip()]

    @property
    def cur_buckets(self) -> list[str]:
        names = [self.cur_bucket, *self.member_cur_buckets.split(",")]
        return list(dict.fromkeys(n.strip() for n in names if n.strip() and "<" not in n))

    @property
    def psycopg_dsn(self) -> str:
        """DSN libpq para psycopg (sin el sufijo de dialecto de SQLAlchemy)."""
        return self.database_url.replace("postgresql+psycopg://", "postgresql://", 1)


@lru_cache
def get_settings() -> Settings:
    return Settings()
