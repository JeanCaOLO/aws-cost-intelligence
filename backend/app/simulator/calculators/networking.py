from decimal import Decimal

from app.simulator.calculators.base import Calculator
from app.simulator.pricing import EGRESS_TIERS
from app.simulator.types import InputSpec


class NetworkingCalculator(Calculator):
    service_code = "AWSDataTransfer"
    label = "Networking (NAT + Egress + Cross-AZ)"
    description = (
        "NAT Gateway por hora y GB procesado, salida a internet escalonada y tráfico entre AZ "
        "(cobrado en ambos sentidos). Los primeros 100 GB de egress solo se descuentan con free tier."
    )
    formula = "C = (N_NAT·H·P_NAT-h + D_NAT-GB·P_NAT-GB) + Σ_k (D_egress,k · P_tier,k) + D_crossAZ·2·P_AZ"
    inputs = (
        InputSpec("nat_gateway_count", "NAT Gateways", default=1, unit="gateways"),
        InputSpec("nat_hours_per_month", "Horas NAT por mes", default=730, unit="h"),
        InputSpec("nat_processed_gb", "Datos procesados por NAT", default=100, unit="GB/mes"),
        InputSpec("internet_egress_gb", "Salida a internet", default=500, unit="GB/mes"),
        InputSpec("cross_az_gb", "Tráfico entre AZ", default=100, unit="GB/mes"),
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
                "NAT Gateway", f"{n_nat} · {hours} · {p_nat_h} + {nat_gb} · {p_nat_gb}",
                n_nat * hours * p_nat_h + nat_gb * p_nat_gb,
            )
        else:
            nat = result.step("NAT Gateway", "sin NAT", Decimal(0))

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
            egress_cost += result.step(f"Egress tramo {tier_label} GB", f"{in_tier} · {p}", in_tier * p)

        if cross_az > 0:
            p_az = prices.get("transfer.cross_az_gb", region).price
            az = result.step("Cross-AZ", f"{cross_az} · 2 · {p_az}", cross_az * 2 * p_az)
        else:
            az = Decimal(0)

        return result.step("Total", f"{nat} + {egress_cost} + {az}", nat + egress_cost + az)
