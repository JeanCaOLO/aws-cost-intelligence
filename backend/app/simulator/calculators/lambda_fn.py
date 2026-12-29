from decimal import Decimal

from app.simulator.calculators.base import Calculator
from app.simulator.pricing import LAMBDA_FREE_GB_SECONDS, LAMBDA_FREE_REQUESTS
from app.simulator.types import InputSpec


class LambdaCalculator(Calculator):
    service_code = "AWSLambda"
    label = "AWS Lambda"
    description = "Funciones x86 o ARM/Graviton: solicitudes + duración en GB-s, con capa gratuita opcional."
    formula = "C = [max(0, N_sol - F_sol)·P_sol + max(0, N_sol·(M_MB/1024)·(T_ms/1000) - F_GBs)·P_GBs]·(1 - d_PA)"
    inputs = (
        InputSpec("requests_per_month", "Invocaciones por mes", default=1_000_000, unit="solicitudes"),
        InputSpec("avg_duration_ms", "Duración promedio", default=200, unit="ms"),
        InputSpec("memory_mb", "Memoria asignada", default=512, unit="MB", min=128),
        InputSpec("architecture", "Arquitectura", type="select", default="arm64", options=("arm64", "x86_64")),
    )

    def compute(self, result, inputs, region, prices, discounts):
        n = inputs["requests_per_month"]
        mem = inputs["memory_mb"]
        dur = inputs["avg_duration_ms"]
        p_req = prices.get("lambda.request", region).price
        p_gbs = prices.get(f"lambda.gb_second:{inputs['architecture']}", region).price
        f_req = LAMBDA_FREE_REQUESTS if discounts.free_tier else Decimal(0)
        f_gbs = LAMBDA_FREE_GB_SECONDS if discounts.free_tier else Decimal(0)

        gb_s = result.step("GB-segundos", f"{n} · ({mem}/1024) · ({dur}/1000)", n * (mem / 1024) * (dur / 1000))
        req_cost = result.step(
            "Costo solicitudes", f"max(0, {n} - {f_req}) · {p_req}", max(Decimal(0), n - f_req) * p_req
        )
        dur_cost = result.step(
            "Costo duración", f"max(0, {gb_s} - {f_gbs}) · {p_gbs}", max(Decimal(0), gb_s - f_gbs) * p_gbs
        )
        return result.step(
            "Total con plan de ahorro",
            f"({req_cost} + {dur_cost}) · (1 - {discounts.sp_rate})",
            (req_cost + dur_cost) * (1 - discounts.sp_rate),
        )
