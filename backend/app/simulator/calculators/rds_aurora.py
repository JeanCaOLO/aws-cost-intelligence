from decimal import Decimal

from app.simulator.calculators.base import Calculator, InputError
from app.simulator.types import InputSpec

DEPLOYMENTS = ("rds_provisioned", "aurora_provisioned", "aurora_serverless_v2")
DB_CLASSES = ("db.t4g.medium", "db.t4g.large", "db.m7g.large", "db.r6g.large", "db.r7g.large")


class RdsAuroraCalculator(Calculator):
    service_code = "AmazonRDS"
    label = "Amazon RDS / Aurora (PostgreSQL)"
    description = "RDS o Aurora aprovisionado por nodo, o Aurora Serverless v2 por ACU promedio."
    formula = (
        "Aprovisionado: C = N_nodos·H·P_inst + S_GB·P_alm + ES_M·P_ES + max(0, R_GB - S_GB)·P_respaldo | "
        "Serverless v2: C = ACU_prom·H·P_ACU + S_GB·P_alm + ES_M·P_ES"
    )
    inputs = (
        InputSpec("deployment", "Modalidad", type="select", default="aurora_serverless_v2", options=DEPLOYMENTS),
        InputSpec("instance_class", "Clase de instancia (aprovisionado)", type="select", default="db.t4g.medium",
                  options=DB_CLASSES),
        InputSpec("node_count", "Nodos (escritura + lectura)", default=1, unit="nodos"),
        InputSpec("hours_per_month", "Horas encendida por mes", default=730, unit="h"),
        InputSpec("acu_avg", "ACU promedio (Serverless v2)", default=1, unit="ACU", min=0),
        InputSpec("storage_gb", "Almacenamiento", default=20, unit="GB"),
        InputSpec("io_millions_per_month", "Operaciones de E/S", default=5, unit="millones/mes",
                  help="Aplica a Aurora Standard; RDS gp3 no cobra E/S."),
        InputSpec("backup_gb", "Respaldo total retenido", default=20, unit="GB",
                  help="Solo se cobra el exceso sobre el almacenamiento aprovisionado."),
    )

    def compute(self, result, inputs, region, prices, discounts):
        deployment = inputs["deployment"]
        hours = inputs["hours_per_month"]
        storage_gb = inputs["storage_gb"]
        io_m = inputs["io_millions_per_month"]
        is_aurora = deployment.startswith("aurora")

        storage_key = "aurora.storage_gb_month" if is_aurora else "rds.storage_gb_month:gp3"
        io_key = "aurora.io_million" if is_aurora else "rds.io_million"

        if deployment == "aurora_serverless_v2":
            acu = inputs["acu_avg"]
            if acu < Decimal("0.5") and acu != 0:
                raise InputError("AmazonRDS.acu_avg: Aurora Serverless v2 tiene mínimo 0.5 ACU (o 0 con pausa automática)")
            p_acu = prices.get("aurora.acu_hour", region).price
            compute = result.step("Capacidad ACU", f"{acu} · {hours} · {p_acu}", acu * hours * p_acu)
        else:
            n = inputs["node_count"]
            inst_key = ("aurora" if is_aurora else "rds") + f".instance_hour:{inputs['instance_class']}"
            p_inst = prices.get(inst_key, region).price
            compute = result.step("Instancias", f"{n} · {hours} · {p_inst}", n * hours * p_inst)

        p_storage = prices.get(storage_key, region).price
        storage = result.step("Almacenamiento", f"{storage_gb} · {p_storage}", storage_gb * p_storage)
        p_io = prices.get(io_key, region).price
        io_cost = result.step("E/S", f"{io_m} · {p_io}", io_m * p_io)

        if deployment == "aurora_serverless_v2":
            return result.step("Total", f"{compute} + {storage} + {io_cost}", compute + storage + io_cost)

        backup_gb = inputs["backup_gb"]
        p_backup = prices.get("aurora.backup_gb_month" if is_aurora else "rds.backup_gb_month", region).price
        backup = result.step(
            "Respaldo excedente", f"max(0, {backup_gb} - {storage_gb}) · {p_backup}",
            max(Decimal(0), backup_gb - storage_gb) * p_backup,
        )
        return result.step(
            "Total", f"{compute} + {storage} + {io_cost} + {backup}", compute + storage + io_cost + backup
        )
