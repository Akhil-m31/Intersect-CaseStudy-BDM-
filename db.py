import csv
import os
import re
import sqlite3
from datetime import datetime
from pathlib import Path

TODAY = "2026-07-31"
MONTHS = ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07"]

TOWN_MAP = {
    "chennai": "Chennai",
    "madras": "Chennai",
    "madurai": "Madurai",
    "mdu": "Madurai",
    "karur": "Karur",
    "tirupur": "Tirupur",
    "tiruppur": "Tirupur",
    "vellore": "Vellore",
    "thanjavur": "Thanjavur",
    "tanjore": "Thanjavur",
    "dindigul": "Dindigul",
    "coimbatore": "Coimbatore",
    "cbe": "Coimbatore",
    "trichy": "Trichy",
    "tiruchirappalli": "Trichy",
    "tirunelveli": "Tirunelveli",
    "nellai": "Tirunelveli",
    "erode": "Erode",
    "salem": "Salem",
}

PURPOSE_MAP = {
    "routine visit": "Routine visit",
    "routine": "Routine visit",
    "followup": "Follow up",
    "follow up": "Follow up",
    "new onboarding": "New onboarding",
    "collection": "Collection",
    "order": "Order",
    "complaint": "Complaint",
    "stock check": "Stock check",
}


def clean_town(raw: str) -> str:
    key = (raw or "").strip().lower()
    return TOWN_MAP.get(key, (raw or "").strip().title())


def parse_date(raw: str):
    s = (raw or "").strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%b-%y", "%d-%m-%Y", "%m/%d/%Y", "%d-%b-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def parse_credit_days(raw: str):
    s = (raw or "").strip().lower()
    if not s:
        return None
    if s == "cod":
        return 0
    m = re.search(r"\d+", s)
    return int(m.group(0)) if m else None


def clean_status(raw: str) -> str:
    s = (raw or "").strip().lower()
    if not s:
        return "Unknown"
    return s.capitalize()


def clean_phone(raw: str):
    digits = re.sub(r"\D", "", raw or "")
    if not digits or digits == "0":
        return None
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def clean_purpose(raw: str):
    s = (raw or "").strip()
    if not s:
        return None
    return PURPOSE_MAP.get(s.lower(), s)


def parse_float(raw: str):
    s = (raw or "").strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_int(raw: str):
    s = (raw or "").strip()
    if not s:
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def get_connection(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def create_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS bdms (
            bdm_code TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            territory TEXT NOT NULL,
            phone TEXT,
            joined TEXT
        );

        CREATE TABLE IF NOT EXISTS outlets (
            outlet_code TEXT PRIMARY KEY,
            outlet_name TEXT NOT NULL,
            outlet_type TEXT NOT NULL,
            town TEXT NOT NULL,
            bdm_code TEXT REFERENCES bdms(bdm_code),
            owner_name TEXT,
            phone TEXT,
            onboarded TEXT,
            credit_days INTEGER,
            latitude REAL,
            longitude REAL,
            status TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS billing_monthly (
            outlet_code TEXT NOT NULL REFERENCES outlets(outlet_code),
            month TEXT NOT NULL,
            units INTEGER NOT NULL,
            value INTEGER NOT NULL,
            PRIMARY KEY (outlet_code, month)
        );

        CREATE TABLE IF NOT EXISTS visit_log (
            visit_id TEXT PRIMARY KEY,
            bdm_code TEXT NOT NULL REFERENCES bdms(bdm_code),
            bdm_name TEXT,
            outlet_code TEXT NOT NULL REFERENCES outlets(outlet_code),
            outlet_name TEXT,
            visit_date TEXT,
            check_in TEXT,
            duration_mins INTEGER,
            purpose TEXT,
            remarks TEXT,
            source TEXT NOT NULL DEFAULT 'csv',
            status TEXT NOT NULL DEFAULT 'confirmed',
            latitude REAL,
            longitude REAL,
            distance_m REAL,
            handshake_code TEXT,
            reason_for_drop TEXT,
            money_collected INTEGER,
            next_order_units INTEGER,
            checklist_json TEXT,
            is_sample INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS promises (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            visit_id TEXT REFERENCES visit_log(visit_id),
            outlet_code TEXT NOT NULL REFERENCES outlets(outlet_code),
            bdm_code TEXT NOT NULL REFERENCES bdms(bdm_code),
            side TEXT NOT NULL CHECK (side IN ('bdm', 'owner')),
            description TEXT NOT NULL,
            due_date TEXT,
            status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'kept', 'broken')),
            created_at TEXT NOT NULL,
            resolved_at TEXT,
            is_sample INTEGER NOT NULL DEFAULT 0
        );

        CREATE INDEX IF NOT EXISTS idx_outlets_bdm ON outlets(bdm_code);
        CREATE INDEX IF NOT EXISTS idx_outlets_town ON outlets(town);
        CREATE INDEX IF NOT EXISTS idx_billing_outlet ON billing_monthly(outlet_code);
        CREATE INDEX IF NOT EXISTS idx_visits_outlet ON visit_log(outlet_code);
        CREATE INDEX IF NOT EXISTS idx_visits_bdm ON visit_log(bdm_code);
        CREATE INDEX IF NOT EXISTS idx_visits_date ON visit_log(visit_date);
        CREATE INDEX IF NOT EXISTS idx_promises_outlet ON promises(outlet_code);
        CREATE INDEX IF NOT EXISTS idx_promises_bdm ON promises(bdm_code);
        """
    )


def load_csvs_into_db(conn: sqlite3.Connection, data_dir: str) -> None:
    data_path = Path(data_dir)

    with open(data_path / "bdms.csv", newline="", encoding="utf-8-sig") as f:
        bdm_rows = list(csv.DictReader(f))

    territory_to_bdm = {}
    bdm_inserts = []
    for r in bdm_rows:
        code = r["BDM Code"].strip()
        territory = clean_town(r["Territory"])
        territory_to_bdm[territory] = code
        bdm_inserts.append(
            (
                code,
                r["Name"].strip(),
                territory,
                clean_phone(r["Phone"]),
                parse_date(r["Joined"]),
            )
        )
    conn.executemany(
        "INSERT INTO bdms (bdm_code, name, territory, phone, joined) VALUES (?, ?, ?, ?, ?)",
        bdm_inserts,
    )

    with open(data_path / "outlets.csv", newline="", encoding="utf-8-sig") as f:
        outlet_rows = list(csv.DictReader(f))

    outlet_names = {}
    outlet_inserts = []
    for r in outlet_rows:
        code = r["Outlet Code"].strip()
        name = r["Outlet Name"].strip()
        town = clean_town(r["Town"])
        bdm_code = territory_to_bdm.get(town)
        outlet_names[code] = name
        outlet_inserts.append(
            (
                code,
                name,
                r["Type"].strip(),
                town,
                bdm_code,
                (r["Owner Name"] or "").strip() or None,
                clean_phone(r["Phone"]),
                parse_date(r["Onboarded"]),
                parse_credit_days(r["Credit Days"]),
                parse_float(r["Latitude"]),
                parse_float(r["Longitude"]),
                clean_status(r["Status"]),
            )
        )
    conn.executemany(
        """
        INSERT INTO outlets (
            outlet_code, outlet_name, outlet_type, town, bdm_code,
            owner_name, phone, onboarded, credit_days, latitude, longitude, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        outlet_inserts,
    )

    with open(data_path / "billing-monthly.csv", newline="", encoding="utf-8-sig") as f:
        billing_rows = list(csv.DictReader(f))

    billing_inserts = [
        (
            r["Outlet Code"].strip(),
            r["Month"].strip(),
            int(r["Units"].strip()),
            int(r["Value"].strip()),
        )
        for r in billing_rows
    ]
    conn.executemany(
        "INSERT INTO billing_monthly (outlet_code, month, units, value) VALUES (?, ?, ?, ?)",
        billing_inserts,
    )

    with open(data_path / "visit-log.csv", newline="", encoding="utf-8-sig") as f:
        visit_rows = list(csv.DictReader(f))

    visit_inserts = []
    for r in visit_rows:
        ocode = r["Outlet Code"].strip()
        oname = (r["Outlet Name"] or "").strip() or outlet_names.get(ocode)
        visit_inserts.append(
            (
                r["Visit ID"].strip(),
                r["BDM Code"].strip(),
                (r["BDM Name"] or "").strip() or None,
                ocode,
                oname,
                parse_date(r["Visit Date"]),
                (r["Check In"] or "").strip() or None,
                parse_int(r["Duration (mins)"]),
                clean_purpose(r["Purpose"]),
                (r["Remarks"] or "").strip() or None,
                "csv",
                "logged",
                0,
            )
        )
    conn.executemany(
        """
        INSERT INTO visit_log (
            visit_id, bdm_code, bdm_name, outlet_code, outlet_name,
            visit_date, check_in, duration_mins, purpose, remarks,
            source, status, is_sample
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        visit_inserts,
    )
    conn.commit()


def seed_sample_visits(conn: sqlite3.Connection) -> None:
    """Seed a few sample visits and promises, clearly marked with is_sample = 1."""
    existing = conn.execute("SELECT COUNT(*) FROM visit_log WHERE is_sample = 1").fetchone()[0]
    if existing > 0:
        return

    samples = [
        (
            "VSAMPLE-001",
            "BDM009",
            "Gowtham S",
            "OA0006",
            "Bharath Telecom",
            "2026-07-30",
            "11:15",
            22,
            "Sample visit",
            "[Sample] Stock check & scheme follow-up; owner requested 2 days",
            "app",
            "confirmed",
            None,
            None,
            8.5,
            "4821",
            "Stock still on hand",
            25000,
            4,
            '[{"label":"Demo iPhone units powered on","done":true}]',
            1,
        ),
        (
            "VSAMPLE-002",
            "BDM002",
            "Prakash M",
            "OA0169",
            "Meenakshi Traders",
            "2026-07-30",
            "15:40",
            12,
            "Sample visit",
            "[Sample] Owner busy with customers — handshake pending",
            "app",
            "unconfirmed",
            None,
            None,
            14.2,
            "7390",
            "Credit / cash crunch",
            None,
            None,
            '[{"label":"iPhone poster or counter card placed","done":true}]',
            1,
        ),
        (
            "VSAMPLE-003",
            "BDM001",
            "Sundar R",
            "OA0003",
            "Anandha Enterprises",
            "2026-07-31",
            "10:05",
            5,
            "Sample visit",
            "[Sample] Shop closed at morning check-in",
            "app",
            "unconfirmed",
            None,
            None,
            19.0,
            "1954",
            "Owner away",
            None,
            None,
            "[]",
            1,
        ),
    ]

    conn.executemany(
        """
        INSERT OR IGNORE INTO visit_log (
            visit_id, bdm_code, bdm_name, outlet_code, outlet_name,
            visit_date, check_in, duration_mins, purpose, remarks,
            source, status, latitude, longitude, distance_m,
            handshake_code, reason_for_drop, money_collected, next_order_units,
            checklist_json, is_sample
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        samples,
    )

    sample_promises = [
        (
            "VSAMPLE-001",
            "OA0006",
            "BDM009",
            "bdm",
            "[Sample] Send updated Independence Day scheme sheet",
            "2026-07-29",
            "open",
            "2026-07-25",
            None,
            1,
        ),
        (
            "VSAMPLE-002",
            "OA0169",
            "BDM002",
            "owner",
            "[Sample] Confirm next order of 5 units after stock count",
            "2026-07-28",
            "open",
            "2026-07-24",
            None,
            1,
        ),
        (
            "VSAMPLE-001",
            "OA0006",
            "BDM009",
            "owner",
            "[Sample] Place 4-unit replenishment order",
            "2026-08-03",
            "open",
            "2026-07-30",
            None,
            1,
        ),
    ]

    conn.executemany(
        """
        INSERT INTO promises (
            visit_id, outlet_code, bdm_code, side, description,
            due_date, status, created_at, resolved_at, is_sample
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sample_promises,
    )
    conn.commit()


def init_db(db_path: str = "counter.db", data_dir: str = "data") -> sqlite3.Connection:
    conn = get_connection(db_path)
    create_schema(conn)
    count = conn.execute("SELECT COUNT(*) FROM bdms").fetchone()[0]
    if count == 0:
        load_csvs_into_db(conn, data_dir)
    seed_sample_visits(conn)
    return conn


def get_outlet_monthly_units(conn: sqlite3.Connection, outlet_code: str) -> dict:
    rows = conn.execute(
        "SELECT month, units FROM billing_monthly WHERE outlet_code = ?",
        (outlet_code,),
    ).fetchall()
    units = {m: 0 for m in MONTHS}
    for r in rows:
        if r["month"] in units:
            units[r["month"]] = r["units"]
    return units
