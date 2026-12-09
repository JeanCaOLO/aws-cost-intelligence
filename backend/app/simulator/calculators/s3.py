from decimal import Decimal

from app.simulator.calculators.base import Calculator
from app.simulator.types import InputSpec

STORAGE_CLASSES = (
    ("storage_standard_gb", "STANDARD", "S3 Standard"),
    ("storage_standard_ia_gb", "STANDARD_IA", "S3 Standard-IA"),
    ("storage_glacier_ir_gb", "GLACIER_IR", "Glacier Instant Retrieval"),
    ("storage_deep_archive_gb", "DEEP_ARCHIVE", "Glacier Deep Archive"),
)


class S3Calculator(Calculator):
    service_code = "AmazonS3"
    label = "Amazon S3"
    description = "Almacenamiento por clase + solicitudes PUT/GET."
    formula = "C = Σ_c (S_c,GB · P_c,GB) + (R_PUT/1000)·P_PUT + (R_GET/1000)·P_GET"
    inputs = tuple(
        InputSpec(name, f"Almacenamiento {label}", default=100 if cls == "STANDARD" else 0, unit="GB")
        for name, cls, label in STORAGE_CLASSES
    ) + (
        InputSpec("put_requests", "Solicitudes PUT/COPY/POST/LIST", default=100_000, unit="solicitudes/mes"),
        InputSpec("get_requests", "Solicitudes GET/SELECT", default=1_000_000, unit="solicitudes/mes"),
    )

    def compute(self, result, inputs, region, prices, discounts):
        total = Decimal(0)
        for name, cls, label in STORAGE_CLASSES:
            gb = inputs[name]
            if gb == 0:
                continue
            p = prices.get(f"s3.storage_gb_month:{cls}", region).price
            total += result.step(f"Almacenamiento {label}", f"{gb} · {p}", gb * p)

        put = inputs["put_requests"]
        get = inputs["get_requests"]
        p_put = prices.get("s3.put_per_1000", region).price
        p_get = prices.get("s3.get_per_1000", region).price
        total += result.step("Solicitudes PUT", f"({put}/1000) · {p_put}", put / 1000 * p_put)
        total += result.step("Solicitudes GET", f"({get}/1000) · {p_get}", get / 1000 * p_get)
        return result.step("Total", "Σ componentes", total)
