from decimal import Decimal

from app.simulator.calculators.base import Calculator
from app.simulator.pricing import EGRESS_TIERS
from app.simulator.types import InputSpec


class NetworkingCalculator(Calculator):
    service_code = "AWSDataTransfer"
    label = "Red (NAT + salida a internet + tráfico entre zonas)"
    description = (
        "Puerta de enlace NAT por hora y GB procesado, salida a internet escalonada y tráfico entre zonas "
        "(cobrado en ambos sentidos). Los primeros 100 GB de salida solo se descuentan con la capa gratuita."
    )
    formula = "C = (N_NAT·H·P_NAT-h + D_NAT-GB·P_NAT-GB) + Σ_k (D_salida,k · P_tramo,k) + D_zonas·2·P_zonas"
    inputs = (
        InputSpec("nat_gateway_count", "Puertas de enlace NAT", default=1, unit="unidades"),
        InputSpec("nat_hours_per_month", "Horas NAT por mes", default=730, unit="h"),
        InputSpec("nat_processed_gb", "Datos procesados por NAT", default=100, unit="GB/mes"),
        InputSpec("internet_egress_gb", "Salida a internet", default=500, unit="GB/mes"),
        InputSpec("cross_az_gb", "Tráfico entre zonas de disponibilidad", default=100, unit="GB/mes"),
    )

    def compute(self, result, inputs, region, prices, discounts):
        n_nat = inputs["nat_gateway_count"]
        hours = inputs["nat_hours_per_month"]
        nat_gb = inputs["nat_processed_gb"]
        egress = inputs["internet_egress_gb"]
        cross_az = inputs["cross_az_gb"]

        if n_nat > 0:
            p_nat_h = prices.get("vpc.nat_hour", region).price
            p_nat_gb = prices.get("vpc.nat_gb", region).price
            nat = result.step(
                "Puerta de enlace NAT", f"{n_nat} · {hours} · {p_nat_h} + {nat_gb} · {p_nat_gb}",
                n_nat * hours * p_nat_h + nat_gb * p_nat_gb,
            )
        else:
            nat = result.step("Puerta de enlace NAT", "sin NAT", Decimal(0))

        egress_cost = Decimal(0)
        for lower, upper, key in EGRESS_TIERS:
            if egress <= lower:
                break
            in_tier = (min(egress, upper) if upper is not None else egress) - lower
            tier_label = key.split(":")[1]
            if lower == 0 and not discounts.free_tier:
                # Sin free tier, el primer tramo se cobra a la tarifa del siguiente tramo.
                key = EGRESS_TIERS[1][2]
            p = prices.get(key, region).price
            egress_cost += result.step(f"Salida a internet, tramo {tier_label.replace('-inf', ' o más')} GB", f"{in_tier} · {p}", in_tier * p)

        if cross_az > 0:
            p_az = prices.get("transfer.cross_az_gb", region).price
            az = result.step("Tráfico entre zonas", f"{cross_az} · 2 · {p_az}", cross_az * 2 * p_az)
        else:
            az = Decimal(0)

        return result.step("Total", f"{nat} + {egress_cost} + {az}", nat + egress_cost + az)
