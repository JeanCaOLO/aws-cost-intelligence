from decimal import Decimal

from app.simulator.calculators.base import Calculator
from app.simulator.types import InputSpec

INSTANCE_TYPES = (
    "t4g.small", "t4g.medium", "t4g.large", "t3.medium", "t3.large",
    "m7g.large", "m7g.xlarge", "m6i.large", "m6i.xlarge",
    "c7g.large", "c7g.xlarge", "r7g.large", "r7g.xlarge",
)

# IOPS incluidas sin costo por volumen según tipo; None = el tipo no cobra IOPS provisionadas.
IOPS_BASELINE = {"gp3": Decimal(3000), "io2": Decimal(0), "gp2": None}


class EC2Calculator(Calculator):
    service_code = "AmazonEC2"
    label = "Amazon EC2 + EBS + IPv4"
    description = "Instancias bajo demanda con volumen EBS por instancia y direcciones IPv4 públicas."
    formula = (
        "C = N_inst·H·P_hora·(1 - d_PA) + (V_GB·P_EBS + max(0, IOPS - base)·P_IOPS)·N_inst + N_IPv4·H·P_IPv4"
    )
    inputs = (
        InputSpec("instance_type", "Tipo de instancia", type="select", default="t4g.medium", options=INSTANCE_TYPES),
        InputSpec("instance_count", "Número de instancias", default=1, unit="instancias"),
        InputSpec("hours_per_month", "Horas encendida por mes", default=730, unit="h"),
        InputSpec("ebs_volume_type", "Tipo de volumen EBS", type="select", default="gp3", options=("gp3", "gp2", "io2")),
        InputSpec("ebs_gb_per_instance", "EBS por instancia", default=40, unit="GB"),
        InputSpec("ebs_iops_per_instance", "IOPS provisionadas por volumen", default=3000, unit="IOPS",
                  help="gp3 incluye 3000 IOPS; io2 cobra todas; gp2 no cobra IOPS."),
        InputSpec("public_ipv4_count", "IPv4 públicas", default=0, unit="direcciones"),
    )

    def compute(self, result, inputs, region, prices, discounts):
        n = inputs["instance_count"]
        hours = inputs["hours_per_month"]
        vol_type = inputs["ebs_volume_type"]
        gb = inputs["ebs_gb_per_instance"]
        iops = inputs["ebs_iops_per_instance"]
        n_ipv4 = inputs["public_ipv4_count"]

        p_hour = prices.get(f"ec2.instance_hour:{inputs['instance_type']}", region).price
        compute = result.step(
            "Cómputo", f"{n} · {hours} · {p_hour} · (1 - {discounts.sp_rate})", n * hours * p_hour * (1 - discounts.sp_rate)
        )

        p_ebs = prices.get(f"ebs.gb_month:{vol_type}", region).price
        storage = result.step("Almacenamiento EBS", f"{gb} · {p_ebs} · {n}", gb * p_ebs * n)

        baseline = IOPS_BASELINE[vol_type]
        if baseline is None:
            iops_cost = result.step("IOPS adicionales", f"{vol_type} no cobra IOPS provisionadas", Decimal(0))
        else:
            p_iops = prices.get(f"ebs.iops_month:{vol_type}", region).price
            iops_cost = result.step(
                "IOPS adicionales",
                f"max(0, {iops} - {baseline}) · {p_iops} · {n}",
                max(Decimal(0), iops - baseline) * p_iops * n,
            )

        if n_ipv4 > 0:
            p_ipv4 = prices.get("ec2.public_ipv4_hour", region).price
            ipv4 = result.step("IPv4 públicas", f"{n_ipv4} · {hours} · {p_ipv4}", n_ipv4 * hours * p_ipv4)
        else:
            ipv4 = result.step("IPv4 públicas", "sin direcciones", Decimal(0))

        return result.step("Total", f"{compute} + {storage} + {iops_cost} + {ipv4}", compute + storage + iops_cost + ipv4)
