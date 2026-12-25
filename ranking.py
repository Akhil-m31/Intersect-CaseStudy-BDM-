from typing import Dict, List, Optional

FEB_TO_JUN = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]
JULY_MONTH = "2026-07"
ALL_MONTHS = FEB_TO_JUN + [JULY_MONTH]

MONTH_FULL_NAMES = {
    "2026-02": "February",
    "2026-03": "March",
    "2026-04": "April",
    "2026-05": "May",
    "2026-06": "June",
    "2026-07": "July",
}

MONTH_SHORT_NAMES = {
    "2026-02": "Feb",
    "2026-03": "Mar",
    "2026-04": "Apr",
    "2026-05": "May",
    "2026-06": "Jun",
    "2026-07": "Jul",
}


def compute_usual(units_by_month: Dict[str, int]) -> float:
    """Usual = average of best 3 months from Feb to Jun (missing = 0)."""
    feb_jun = [int(units_by_month.get(m, 0) or 0) for m in FEB_TO_JUN]
    best_three = sorted(feb_jun, reverse=True)[:3]
    return sum(best_three) / 3.0


def compute_drop(units_by_month: Dict[str, int]) -> float:
    """Drop = usual minus July units."""
    usual = compute_usual(units_by_month)
    july = int(units_by_month.get(JULY_MONTH, 0) or 0)
    return usual - july


def _format_num(val: float) -> str:
    if abs(val - round(val)) < 0.05:
        return str(int(round(val)))
    return f"{val:.1f}"


def build_plain_reason(units_by_month: Dict[str, int], usual: float, july_units: int) -> str:
    """Build a plain-English reason explaining why this shop is ranked here."""
    if usual <= 0 and july_units == 0:
        return "No units billed between Feb and Jul."
    if usual <= 0 and july_units > 0:
        return f"New activity: {july_units} units in July (0 earlier)."

    # Find peak Feb-Jun month
    peak_m = max(FEB_TO_JUN, key=lambda m: int(units_by_month.get(m, 0) or 0))
    peak_u = int(units_by_month.get(peak_m, 0) or 0)
    peak_label = MONTH_SHORT_NAMES[peak_m]
    usual_str = _format_num(usual)

    if july_units == 0:
        return f"Usually {usual_str}/mo (peaked at {peak_u} in {peak_label}), 0 in July."
    if usual > july_units:
        return f"Usually {usual_str}/mo (peaked at {peak_u} in {peak_label}), down to {july_units} in July."
    return f"Steady at {july_units} units in July (usual {usual_str}/mo)."


def rank_shops_for_bdm(shops: List[dict], limit: Optional[int] = 7) -> List[dict]:
    """
    Rank a BDM's shops by (usual - July) descending.
    Each shop dict must contain 'outlet_code' and 'units_by_month'.
    """
    enriched = []
    for shop in shops:
        units = shop.get("units_by_month") or {}
        usual = compute_usual(units)
        july_units = int(units.get(JULY_MONTH, 0) or 0)
        drop = usual - july_units
        item = dict(shop)
        item["usual"] = round(usual, 1)
        item["july_units"] = july_units
        item["drop"] = round(drop, 1)
        item["reason"] = build_plain_reason(units, usual, july_units)
        enriched.append(item)

    enriched.sort(key=lambda x: (-x["drop"], -x["usual"], x["outlet_code"]))
    if limit is not None:
        return enriched[:limit]
    return enriched
