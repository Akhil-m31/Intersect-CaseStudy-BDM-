import math
import random
import sqlite3
from typing import Dict, List, Optional

CHECKLISTS_BY_TYPE: Dict[str, List[str]] = {
    "Premium Reseller": [
        "Demo iPhone units powered on",
        "Apple display table & lighting clean",
        "Price & EMI cards updated",
        "Fast-moving SKUs in stock",
        "Staff briefed on current scheme",
    ],
    "Mobile Specialist": [
        "iPhone display visible at front counter",
        "Storefront branding & standee intact",
        "Top 3 selling models stocked",
        "EMI & exchange offer explained",
        "Competitor stock check noted",
    ],
    "General Trade": [
        "iPhone poster or counter card placed",
        "Owner briefed on current margin & scheme",
        "At least 1-2 fast-moving units on hand",
        "Credit & payment terms clear",
    ],
    "Multi-Yard": [
        "Multi-brand counter share checked",
        "Hero SKU visibility at main bay",
        "Scheme sheet shared with floor lead",
        "Branch stock transfer need checked",
        "Next dispatch slot confirmed",
    ],
}

DEFAULT_CHECKLIST = [
    "iPhone display clean & visible",
    "Current scheme & margin discussed",
    "Stock on hand checked",
    "Payment / credit status clear",
]

TAMIL_PHRASE_MAP = {
    "send scheme details": "திட்ட விவரங்களை அனுப்புவேன்",
    "deliver stock": "சரக்கு அனுப்பி வைக்கப்படும்",
    "arrange demo unit": "டெமோ யூனிட் ஏற்பாடு செய்யப்படும்",
    "place order": "புதிய ஆர்டர் கொடுப்பார்",
    "clear pending payment": "நிலுவை தொகையை செலுத்துவார்",
    "display standee": "ஸ்டாண்டி / போஸ்டர் வைக்கப்படும்",
}


def get_checklist_for_type(outlet_type: Optional[str]) -> List[str]:
    items = CHECKLISTS_BY_TYPE.get((outlet_type or "").strip(), DEFAULT_CHECKLIST)
    return items[:5]


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in meters between two lat/lon points."""
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def find_nearby_outlets(
    conn: sqlite3.Connection,
    outlet_code: str,
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    radius_m: float = 30.0,
) -> dict:
    """
    Signature 2: Check if another shop is within 30m.
    Uses provided (lat, lon) if given, otherwise falls back to the outlet's stored coordinates.
    """
    target = conn.execute(
        "SELECT outlet_code, outlet_name, town, latitude, longitude FROM outlets WHERE outlet_code = ?",
        (outlet_code,),
    ).fetchone()
    if not target:
        return {"selected_distance_m": None, "nearby": []}

    ref_lat = lat if lat is not None else target["latitude"]
    ref_lon = lon if lon is not None else target["longitude"]
    if ref_lat is None or ref_lon is None:
        return {"selected_distance_m": None, "nearby": []}

    selected_distance = None
    if lat is not None and lon is not None and target["latitude"] is not None and target["longitude"] is not None:
        selected_distance = round(haversine_m(lat, lon, target["latitude"], target["longitude"]), 1)

    candidates = conn.execute(
        """
        SELECT outlet_code, outlet_name, outlet_type, owner_name, town, latitude, longitude
        FROM outlets
        WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND outlet_code != ?
        """,
        (outlet_code,),
    ).fetchall()

    nearby = []
    for c in candidates:
        d = haversine_m(ref_lat, ref_lon, c["latitude"], c["longitude"])
        if d <= radius_m:
            nearby.append(
                {
                    "outlet_code": c["outlet_code"],
                    "outlet_name": c["outlet_name"],
                    "outlet_type": c["outlet_type"],
                    "owner_name": c["owner_name"],
                    "town": c["town"],
                    "distance_m": round(d, 1),
                }
            )
    nearby.sort(key=lambda x: x["distance_m"])
    return {"selected_distance_m": selected_distance, "nearby": nearby}


def generate_handshake_code() -> str:
    return f"{random.randint(1000, 9999)}"


def format_promise_tamil(side: str, description: str, due_date: Optional[str]) -> str:
    desc_clean = (description or "").strip()
    mapped = TAMIL_PHRASE_MAP.get(desc_clean.lower())
    text_ta = f"{mapped} ({desc_clean})" if mapped else desc_clean
    who_ta = "BDM உறுதிமொழி" if side == "bdm" else "உரிமையாளர் உறுதிமொழி"
    due_ta = f" • கடைசி தேதி: {due_date}" if due_date else ""
    return f"{who_ta}: {text_ta}{due_ta}"
