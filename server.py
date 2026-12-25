import json
import mimetypes
import threading
import os
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from db import MONTHS, TODAY, get_outlet_monthly_units, init_db
from ranking import (
    MONTH_SHORT_NAMES,
    compute_usual,
    rank_shops_for_bdm,
)
from visit_logic import (
    find_nearby_outlets,
    format_promise_tamil,
    generate_handshake_code,
    get_checklist_for_type,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = os.environ.get("DB_PATH", str(BASE_DIR / "counter.db"))
DATA_DIR = os.environ.get("DATA_DIR", str(BASE_DIR / "data"))


DB_LOCK = threading.RLock()


class CounterHandler(BaseHTTPRequestHandler):
    server_version = "CounterHTTP/1.0"

    def log_message(self, format, *args):
        # Keep stdout clean and concise
        print(f"[{self.log_date_time_string()}] {format % args}")

    def send_json(self, status: int, payload) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_static(self, rel_path: str) -> None:
        if rel_path in ("", "/"):
            rel_path = "index.html"
        else:
            rel_path = rel_path.lstrip("/")

        target = (STATIC_DIR / rel_path).resolve()
        if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
            target = STATIC_DIR / "index.html"
            if not target.is_file():
                self.send_json(404, {"error": "Not found"})
                return

        mime, _ = mimetypes.guess_type(str(target))
        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", f"{mime or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def read_json_body(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def _load_bdm_shops(self, conn, bdm_code: str):
        outlet_rows = conn.execute(
            """
            SELECT outlet_code, outlet_name, outlet_type, town, owner_name, phone,
                   credit_days, status, latitude, longitude
            FROM outlets
            WHERE bdm_code = ?
            """,
            (bdm_code,),
        ).fetchall()
        if not outlet_rows:
            return []

        codes = [r["outlet_code"] for r in outlet_rows]
        placeholders = ",".join("?" for _ in codes)

        billing_rows = conn.execute(
            f"SELECT outlet_code, month, units FROM billing_monthly WHERE outlet_code IN ({placeholders})",
            codes,
        ).fetchall()
        billing_map = {}
        for r in billing_rows:
            billing_map.setdefault(r["outlet_code"], {})[r["month"]] = r["units"]

        visit_rows = conn.execute(
            f"""
            SELECT outlet_code, MAX(visit_date) AS last_visit_date
            FROM visit_log
            WHERE outlet_code IN ({placeholders})
            GROUP BY outlet_code
            """,
            codes,
        ).fetchall()
        last_visit_map = {r["outlet_code"]: r["last_visit_date"] for r in visit_rows}

        promise_rows = conn.execute(
            f"""
            SELECT outlet_code, COUNT(*) AS cnt
            FROM promises
            WHERE outlet_code IN ({placeholders}) AND status = 'open'
            GROUP BY outlet_code
            """,
            codes,
        ).fetchall()
        promise_map = {r["outlet_code"]: r["cnt"] for r in promise_rows}

        shops = []
        for r in outlet_rows:
            d = dict(r)
            d["units_by_month"] = billing_map.get(d["outlet_code"], {})
            d["last_visit_date"] = last_visit_map.get(d["outlet_code"])
            d["open_promises_count"] = promise_map.get(d["outlet_code"], 0)
            shops.append(d)
        return shops

    def _compute_quiet_shops(self, conn, limit: int = 50):
        outlet_rows = conn.execute(
            """
            SELECT o.outlet_code, o.outlet_name, o.outlet_type, o.town, o.owner_name, o.phone,
                   o.status, o.bdm_code, b.name AS bdm_name
            FROM outlets o
            LEFT JOIN bdms b ON b.bdm_code = o.bdm_code
            """
        ).fetchall()
        billing_rows = conn.execute("SELECT outlet_code, month, units FROM billing_monthly").fetchall()
        billing_map = {}
        for r in billing_rows:
            billing_map.setdefault(r["outlet_code"], {})[r["month"]] = r["units"]

        visit_rows = conn.execute(
            "SELECT outlet_code, MAX(visit_date) AS last_visit_date FROM visit_log GROUP BY outlet_code"
        ).fetchall()
        last_visit_map = {r["outlet_code"]: r["last_visit_date"] for r in visit_rows}

        enriched = []
        for r in outlet_rows:
            d = dict(r)
            d["units_by_month"] = billing_map.get(d["outlet_code"], {})
            last_v = last_visit_map.get(d["outlet_code"])
            d["last_visit_date"] = last_v
            if last_v is None or last_v < "2026-07-01":
                enriched.append(d)

        ranked = rank_shops_for_bdm(enriched, limit=None)
        quiet = [s for s in ranked if s["drop"] >= 5]
        for s in quiet:
            u = s.pop("units_by_month", {})
            s["months"] = [
                {"month": m, "label": MONTH_SHORT_NAMES[m], "units": int(u.get(m, 0) or 0)}
                for m in MONTHS
            ]
        return quiet[:limit]

    def do_GET(self):
        with DB_LOCK:
            self.handle_get()

    def do_POST(self):
        with DB_LOCK:
            try:
                self.handle_post()
            except (ValueError, TypeError, AttributeError):
                self.server.db_conn.rollback()
                self.send_json(400, {"error": "Invalid input. Check the numbers and try again."})

    def handle_get(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        conn = self.server.db_conn

        if path == "/api/health":
            counts = {
                "bdms": conn.execute("SELECT COUNT(*) FROM bdms").fetchone()[0],
                "outlets": conn.execute("SELECT COUNT(*) FROM outlets").fetchone()[0],
                "billing_monthly": conn.execute("SELECT COUNT(*) FROM billing_monthly").fetchone()[0],
                "visit_log": conn.execute("SELECT COUNT(*) FROM visit_log").fetchone()[0],
            }
            self.send_json(200, {"status": "ok", "today": TODAY, "counts": counts})
            return

        if path == "/api/bdms":
            rows = conn.execute(
                """
                SELECT b.bdm_code, b.name, b.territory, b.phone, b.joined,
                       COUNT(o.outlet_code) AS outlet_count
                FROM bdms b
                LEFT JOIN outlets o ON o.bdm_code = b.bdm_code
                GROUP BY b.bdm_code
                ORDER BY b.bdm_code
                """
            ).fetchall()
            self.send_json(200, {"bdms": [dict(r) for r in rows]})
            return

        if path == "/api/stats":
            towns = conn.execute(
                "SELECT town, COUNT(*) AS count FROM outlets GROUP BY town ORDER BY town"
            ).fetchall()
            statuses = conn.execute(
                "SELECT status, COUNT(*) AS count FROM outlets GROUP BY status ORDER BY count DESC"
            ).fetchall()
            unassigned = conn.execute(
                "SELECT COUNT(*) FROM outlets WHERE bdm_code IS NULL"
            ).fetchone()[0]
            self.send_json(
                200,
                {
                    "today": TODAY,
                    "unassigned_outlets": unassigned,
                    "towns": [dict(r) for r in towns],
                    "statuses": [dict(r) for r in statuses],
                },
            )
            return

        if path == "/api/outlets":
            bdm_code = qs.get("bdm_code", [None])[0]
            town = qs.get("town", [None])[0]
            query = "SELECT * FROM outlets WHERE 1=1"
            params = []
            if bdm_code:
                query += " AND bdm_code = ?"
                params.append(bdm_code)
            if town:
                query += " AND town = ?"
                params.append(town)
            query += " ORDER BY outlet_code"
            rows = conn.execute(query, params).fetchall()
            self.send_json(200, {"outlets": [dict(r) for r in rows]})
            return

        if path.startswith("/api/bdm/") and path.endswith("/home"):
            parts = path.strip("/").split("/")
            if len(parts) == 4:
                bdm_code = parts[2]
                shops = self._load_bdm_shops(conn, bdm_code)
                done = {r[0] for r in conn.execute("SELECT outlet_code FROM visit_log WHERE source = 'app' AND visit_date = ? AND is_sample = 0", (TODAY,))}
                shops = [x for x in shops if x["outlet_code"] not in done]
                top7 = rank_shops_for_bdm(shops, limit=7)
                for s in top7:
                    u = s.pop("units_by_month", {})
                    s["months"] = [
                        {"month": m, "label": MONTH_SHORT_NAMES[m], "units": int(u.get(m, 0) or 0)}
                        for m in MONTHS
                    ]
                self.send_json(200, {"bdm_code": bdm_code, "today": TODAY, "shops": top7})
                return

        if path.startswith("/api/bdm/") and path.endswith("/shops"):
            parts = path.strip("/").split("/")
            if len(parts) == 4:
                bdm_code = parts[2]
                q = (qs.get("q", [""])[0] or "").strip().lower()
                shops = self._load_bdm_shops(conn, bdm_code)
                ranked = rank_shops_for_bdm(shops, limit=None)
                if q:
                    ranked = [
                        s
                        for s in ranked
                        if q in (s["outlet_name"] or "").lower()
                        or q in (s["owner_name"] or "").lower()
                        or q in (s["phone"] or "").lower()
                        or q in (s["outlet_code"] or "").lower()
                    ]
                for s in ranked:
                    u = s.pop("units_by_month", {})
                    s["months"] = [
                        {"month": m, "label": MONTH_SHORT_NAMES[m], "units": int(u.get(m, 0) or 0)}
                        for m in MONTHS
                    ]
                self.send_json(200, {"bdm_code": bdm_code, "shops": ranked})
                return

        if path.startswith("/api/bdm/") and path.endswith("/promises"):
            parts = path.strip("/").split("/")
            if len(parts) == 4:
                bdm_code = parts[2]
                rows = conn.execute(
                    """
                    SELECT p.id, p.visit_id, p.outlet_code, o.outlet_name, o.owner_name, o.town,
                           p.side, p.description, p.due_date, p.status, p.created_at, p.resolved_at
                    FROM promises p
                    JOIN outlets o ON o.outlet_code = p.outlet_code
                    WHERE p.bdm_code = ?
                    ORDER BY CASE WHEN p.status = 'open' THEN 0 ELSE 1 END,
                             COALESCE(p.due_date, '9999-12-31') ASC,
                             p.id DESC
                    """,
                    (bdm_code,),
                ).fetchall()
                self.send_json(200, {"bdm_code": bdm_code, "today": TODAY, "promises": [dict(r) for r in rows]})
                return

        if path.startswith("/api/outlets/") and path.endswith("/visit-context"):
            parts = path.strip("/").split("/")
            if len(parts) == 4:
                outlet_code = parts[2]
                row = conn.execute("SELECT * FROM outlets WHERE outlet_code = ?", (outlet_code,)).fetchone()
                if not row:
                    self.send_json(404, {"error": "Outlet not found"})
                    return
                outlet = dict(row)
                lat_q = qs.get("lat", [None])[0]
                lon_q = qs.get("lon", [None])[0]
                lat = float(lat_q) if lat_q not in (None, "") else None
                lon = float(lon_q) if lon_q not in (None, "") else None

                nearby_info = find_nearby_outlets(conn, outlet_code, lat=lat, lon=lon, radius_m=30.0)
                open_promises = conn.execute(
                    """
                    SELECT id, side, description, due_date, created_at
                    FROM promises
                    WHERE outlet_code = ? AND status = 'open'
                    ORDER BY COALESCE(due_date, '9999-12-31') ASC, id ASC
                    """,
                    (outlet_code,),
                ).fetchall()
                self.send_json(
                    200,
                    {
                        "outlet": outlet,
                        "today": TODAY,
                        "checklist": get_checklist_for_type(outlet.get("outlet_type")),
                        "open_promises": [dict(r) for r in open_promises],
                        "nearby_conflict": nearby_info["nearby"],
                        "selected_distance_m": nearby_info["selected_distance_m"],
                    },
                )
                return

        if path.startswith("/api/outlets/"):
            outlet_code = path.strip("/").split("/")[-1]
            row = conn.execute(
                "SELECT * FROM outlets WHERE outlet_code = ?", (outlet_code,)
            ).fetchone()
            if not row:
                self.send_json(404, {"error": "Outlet not found"})
                return
            outlet = dict(row)
            units_by_month = get_outlet_monthly_units(conn, outlet_code)
            val_rows = conn.execute(
                "SELECT month, value FROM billing_monthly WHERE outlet_code = ?",
                (outlet_code,),
            ).fetchall()
            values_by_month = {r["month"]: r["value"] for r in val_rows}
            months = [
                {
                    "month": m,
                    "label": MONTH_SHORT_NAMES[m],
                    "units": units_by_month.get(m, 0),
                    "value": values_by_month.get(m, 0),
                }
                for m in MONTHS
            ]
            usual = round(compute_usual(units_by_month), 1)
            july_units = units_by_month.get("2026-07", 0)
            last_visit_row = conn.execute(
                """
                SELECT visit_id, bdm_code, bdm_name, visit_date, check_in, duration_mins,
                       purpose, remarks, status, distance_m, is_sample
                FROM visit_log
                WHERE outlet_code = ?
                ORDER BY visit_date DESC, check_in DESC, visit_id DESC
                LIMIT 1
                """,
                (outlet_code,),
            ).fetchone()
            promise_rows = conn.execute(
                """
                SELECT id, side, description, due_date, status, created_at
                FROM promises
                WHERE outlet_code = ? AND status = 'open'
                ORDER BY due_date ASC, id ASC
                """,
                (outlet_code,),
            ).fetchall()
            self.send_json(
                200,
                {
                    "outlet": outlet,
                    "months": months,
                    "usual": usual,
                    "july_units": july_units,
                    "drop": round(usual - july_units, 1),
                    "last_visit": dict(last_visit_row) if last_visit_row else None,
                    "open_promises": [dict(r) for r in promise_rows],
                },
            )
            return

        if path == "/api/manager/home":
            unconfirmed = conn.execute(
                """
                SELECT v.visit_id, v.bdm_code, v.bdm_name, v.outlet_code, v.outlet_name,
                       o.town, v.visit_date, v.check_in, v.duration_mins, v.distance_m,
                       v.status, v.remarks, v.is_sample
                FROM visit_log v
                LEFT JOIN outlets o ON o.outlet_code = v.outlet_code
                WHERE v.status = 'unconfirmed'
                ORDER BY v.visit_date DESC, v.check_in DESC, v.visit_id DESC
                """
            ).fetchall()

            overdue = conn.execute(
                """
                SELECT p.id, p.outlet_code, o.outlet_name, o.town, p.bdm_code, b.name AS bdm_name,
                       p.side, p.description, p.due_date, p.is_sample
                FROM promises p
                JOIN outlets o ON o.outlet_code = p.outlet_code
                JOIN bdms b ON b.bdm_code = p.bdm_code
                WHERE p.status = 'open' AND p.due_date IS NOT NULL AND p.due_date < ?
                ORDER BY p.due_date ASC, p.id ASC
                """,
                (TODAY,),
            ).fetchall()

            quiet = self._compute_quiet_shops(conn, limit=15)
            counts = {}
            for town, reason, sample in conn.execute("SELECT o.town, v.reason_for_drop, v.is_sample FROM visit_log v JOIN outlets o ON o.outlet_code = v.outlet_code WHERE COALESCE(v.reason_for_drop, '') <> ''"):
                main = reason.split(" — ")[0].split(" - ")[0].strip()
                row = counts.setdefault((town, main), {"town": town, "reason": main, "count": 0, "samples": 0})
                row["count"] += 1
                row["samples"] += sample
            drop_reasons = sorted(counts.values(), key=lambda r: (-r["count"], r["town"], r["reason"]))
            self.send_json(
                200,
                {
                    "today": TODAY,
                    "unconfirmed_visits": [dict(r) for r in unconfirmed],
                    "overdue_promises": [dict(r) for r in overdue],
                    "quiet_shops": quiet,
                    "drop_reasons": drop_reasons,
                },
            )
            return

        if path == "/api/manager/visits":
            status_filter = qs.get("status", ["all"])[0]
            bdm_filter = qs.get("bdm_code", [""])[0]
            query = """
                SELECT v.visit_id, v.bdm_code, v.bdm_name, v.outlet_code, v.outlet_name,
                       o.town, v.visit_date, v.check_in, v.duration_mins, v.distance_m,
                       v.status, v.purpose, v.remarks, v.source, v.is_sample, v.reason_for_drop, v.money_collected, v.next_order_units
                FROM visit_log v
                LEFT JOIN outlets o ON o.outlet_code = v.outlet_code
                WHERE 1=1
            """
            params = []
            if status_filter in ("unconfirmed", "confirmed"):
                query += " AND v.status = ?"
                params.append(status_filter)
            search = qs.get("q", [""])[0].strip()
            if search:
                query += " AND (v.outlet_name LIKE ? OR v.bdm_name LIKE ? OR v.outlet_code LIKE ? OR o.town LIKE ?)"
                params += [f"%{search}%"] * 4
            if bdm_filter:
                query += " AND v.bdm_code = ?"
                params.append(bdm_filter)
            query += """
                ORDER BY CASE WHEN v.status = 'unconfirmed' THEN 0 ELSE 1 END,
                         v.visit_date DESC, v.check_in DESC, v.visit_id DESC
                LIMIT 100
            """
            rows = conn.execute(query, params).fetchall()
            self.send_json(200, {"visits": [dict(r) for r in rows]})
            return

        if path == "/api/manager/quiet-shops":
            quiet = self._compute_quiet_shops(conn, limit=50)
            self.send_json(200, {"today": TODAY, "shops": quiet})
            return

        if path == "/api/manager/bdms":
            rows = conn.execute(
                """
                SELECT b.bdm_code, b.name, b.territory, b.phone,
                       (SELECT COUNT(*) FROM outlets o WHERE o.bdm_code = b.bdm_code) AS outlet_count,
                       (SELECT COUNT(*) FROM visit_log v WHERE v.bdm_code = b.bdm_code AND v.visit_date >= '2026-07-01') AS visits_july,
                       (SELECT COUNT(*) FROM visit_log v WHERE v.bdm_code = b.bdm_code AND v.status = 'unconfirmed') AS unconfirmed_count,
                       (SELECT COUNT(*) FROM promises p WHERE p.bdm_code = b.bdm_code AND p.status = 'open') AS open_promises,
                       (SELECT COUNT(*) FROM promises p WHERE p.bdm_code = b.bdm_code AND p.status = 'open' AND p.due_date IS NOT NULL AND p.due_date < ?) AS overdue_promises
                FROM bdms b
                ORDER BY unconfirmed_count DESC, overdue_promises DESC, b.bdm_code ASC
                """,
                (TODAY,),
            ).fetchall()
            self.send_json(200, {"today": TODAY, "bdms": [dict(r) for r in rows]})
            return

        if path.startswith("/api/"):
            self.send_json(404, {"error": "API endpoint not found"})
            return

        self.send_static(path)

    def handle_post(self):
        parsed = urlparse(self.path)
        path = parsed.path
        conn = self.server.db_conn
        body = self.read_json_body()

        if path == "/api/visits":
            outlet_code = (body.get("outlet_code") or "").strip()
            bdm_code = (body.get("bdm_code") or "").strip()
            outlet = conn.execute("SELECT * FROM outlets WHERE outlet_code = ?", (outlet_code,)).fetchone()
            bdm = conn.execute("SELECT * FROM bdms WHERE bdm_code = ?", (bdm_code,)).fetchone()
            if not outlet or not bdm:
                self.send_json(400, {"error": "Invalid outlet_code or bdm_code"})
                return

            owner_name = (body.get("owner_name") or "").strip()

            for upd in body.get("promise_updates") or []:
                pid = upd.get("id")
                st = upd.get("status")
                if pid and st in ("kept", "broken"):
                    conn.execute(
                        "UPDATE promises SET status = ?, resolved_at = ? WHERE id = ? AND outlet_code = ?",
                        (st, TODAY, pid, outlet_code),
                    )

            visit_id = f"VAPP-{uuid.uuid4().hex[:8].upper()}"
            check_in = (body.get("check_in") or datetime.now().strftime("%H:%M")).strip()
            duration_mins = body.get("duration_mins")
            if duration_mins is None or duration_mins == "":
                duration_mins = None
            else:
                duration_mins = int(duration_mins)

            lat = body.get("latitude")
            lon = body.get("longitude")
            lat_f = float(lat) if lat not in (None, "") else None
            lon_f = float(lon) if lon not in (None, "") else None

            nearby_info = find_nearby_outlets(conn, outlet_code, lat=lat_f, lon=lon_f, radius_m=30.0)
            distance_m = nearby_info["selected_distance_m"]

            handshake_code = generate_handshake_code()
            reason_for_drop = (body.get("reason_for_drop") or "").strip() or None
            money_collected = body.get("money_collected")
            money_val = int(money_collected) if money_collected not in (None, "") else None
            next_order = body.get("next_order_units")
            next_order_val = int(next_order) if next_order not in (None, "") else None
            checklist_json = json.dumps(body.get("checklist") or [])

            conn.execute(
                """
                INSERT INTO visit_log (
                    visit_id, bdm_code, bdm_name, outlet_code, outlet_name,
                    visit_date, check_in, duration_mins, purpose, remarks,
                    source, status, latitude, longitude, distance_m,
                    handshake_code, reason_for_drop, money_collected, next_order_units,
                    checklist_json, is_sample
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'app', 'unconfirmed', ?, ?, ?, ?, ?, ?, ?, ?, 0)
                """,
                (
                    visit_id,
                    bdm_code,
                    bdm["name"],
                    outlet_code,
                    outlet["outlet_name"],
                    TODAY,
                    check_in,
                    duration_mins,
                    "Field visit",
                    reason_for_drop,
                    lat_f,
                    lon_f,
                    distance_m,
                    handshake_code,
                    reason_for_drop,
                    money_val,
                    next_order_val,
                    checklist_json,
                ),
            )

            english_promises = []
            tamil_promises = []
            for side_key, field_text, field_due in (
                ("bdm", "bdm_promise", "bdm_due_date"),
                ("owner", "owner_promise", "owner_due_date"),
            ):
                desc = (body.get(field_text) or "").strip()
                due = (body.get(field_due) or "").strip() or None
                if desc:
                    conn.execute(
                        """
                        INSERT INTO promises (visit_id, outlet_code, bdm_code, side, description, due_date, status, created_at, is_sample)
                        VALUES (?, ?, ?, ?, ?, ?, 'open', ?, 0)
                        """,
                        (visit_id, outlet_code, bdm_code, side_key, desc, due, TODAY),
                    )
                    who_en = "BDM promised" if side_key == "bdm" else "Owner promised"
                    english_promises.append(f"{who_en}: {desc}" + (f" (Due: {due})" if due else ""))
                    tamil_promises.append(format_promise_tamil(side_key, desc, due))

            conn.commit()
            self.send_json(
                201,
                {
                    "visit_id": visit_id,
                    "outlet_name": outlet["outlet_name"],
                    "owner_name": owner_name or outlet["owner_name"],
                    "handshake_code": handshake_code,
                    "status": "unconfirmed",
                    "money_collected": money_val,
                    "next_order_units": next_order_val,
                    "english_promises": english_promises,
                    "tamil_promises": tamil_promises,
                },
            )
            return

        if path.startswith("/api/visits/") and path.endswith("/handshake"):
            parts = path.strip("/").split("/")
            if len(parts) == 4:
                visit_id = parts[2]
                visit = conn.execute("SELECT * FROM visit_log WHERE visit_id = ?", (visit_id,)).fetchone()
                if not visit:
                    self.send_json(404, {"error": "Visit not found"})
                    return
                action = body.get("action")
                if action == "confirm":
                    code = str(body.get("code") or "").strip()
                    if code != str(visit["handshake_code"] or ""):
                        self.send_json(400, {"error": "Handshake code does not match. Please check with the shop owner."})
                        return
                    conn.execute("UPDATE visit_log SET status = 'confirmed' WHERE visit_id = ?", (visit_id,))
                    conn.commit()
                    self.send_json(200, {"visit_id": visit_id, "status": "confirmed"})
                    return
                if action == "unconfirmed":
                    reason = (body.get("reason") or "Owner busy / Shop closed").strip()
                    existing_remarks = visit["remarks"] or ""
                    new_remarks = f"{existing_remarks} | {reason}".strip(" |")
                    conn.execute(
                        "UPDATE visit_log SET status = 'unconfirmed', remarks = ? WHERE visit_id = ?",
                        (new_remarks, visit_id),
                    )
                    conn.commit()
                    self.send_json(200, {"visit_id": visit_id, "status": "unconfirmed", "reason": reason})
                    return
                self.send_json(400, {"error": "Invalid handshake action"})
                return

        if path.startswith("/api/promises/") and path.endswith("/status"):
            parts = path.strip("/").split("/")
            if len(parts) == 4:
                pid = parts[2]
                st = body.get("status")
                if st not in ("kept", "broken", "open"):
                    self.send_json(400, {"error": "Invalid status"})
                    return
                resolved = TODAY if st in ("kept", "broken") else None
                conn.execute("UPDATE promises SET status = ?, resolved_at = ? WHERE id = ?", (st, resolved, pid))
                conn.commit()
                self.send_json(200, {"id": pid, "status": st})
                return

        self.send_json(404, {"error": "API endpoint not found"})


def create_server(host: str = "0.0.0.0", port: int = 8000, db_path: str = DB_PATH, data_dir: str = DATA_DIR):
    conn = init_db(db_path=db_path, data_dir=data_dir)
    server = ThreadingHTTPServer((host, port), CounterHandler)
    # Old-log rows were never confirmed by an owner; some outlets have no name.
    conn.execute("UPDATE visit_log SET status = 'logged' WHERE source = 'csv' AND is_sample = 0 AND status = 'confirmed'")
    for table in ("outlets", "visit_log"):
        conn.execute(f"UPDATE {table} SET outlet_name = 'Unnamed shop ' || outlet_code WHERE outlet_name IS NULL OR TRIM(outlet_name) = ''")
    conn.commit()
    server.db_conn = conn
    return server


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    srv = create_server(host="0.0.0.0", port=port)
    print(f"Counter server listening on http://0.0.0.0:{port}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        srv.server_close()
