import os
import tempfile
import unittest

from db import init_db
from visit_logic import (
    find_nearby_outlets,
    format_promise_tamil,
    get_checklist_for_type,
    haversine_m,
)


class TestVisitLogic(unittest.TestCase):
    def test_checklists_max_5_and_distinct_per_type(self):
        types = ["Premium Reseller", "Mobile Specialist", "General Trade", "Multi-Yard"]
        seen = set()
        for t in types:
            items = get_checklist_for_type(t)
            self.assertGreaterEqual(len(items), 1)
            self.assertLessEqual(len(items), 5)
            seen.add(tuple(items))
        self.assertEqual(len(seen), 4)

    def test_haversine_distance(self):
        # Same point = 0m
        self.assertEqual(haversine_m(13.0827, 80.2707, 13.0827, 80.2707), 0.0)
        # ~111m per 0.001 degree latitude
        d = haversine_m(13.0827, 80.2707, 13.0837, 80.2707)
        self.assertTrue(100 < d < 120)

    def test_nearby_outlet_within_30m(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "test.db")
            data_dir = os.path.join(os.path.dirname(__file__), "..", "data")
            conn = init_db(db_path=db_path, data_dir=data_dir)
            try:
                # OA0169 & OA0812 in Madurai are at the same coordinates
                res = find_nearby_outlets(conn, "OA0169", radius_m=30.0)
                nearby_codes = [x["outlet_code"] for x in res["nearby"]]
                self.assertIn("OA0812", nearby_codes)
            finally:
                conn.close()

    def test_tamil_promise_formatting(self):
        ta = format_promise_tamil("owner", "Place order", "2026-08-05")
        self.assertIn("உரிமையாளர் உறுதிமொழி", ta)
        self.assertIn("2026-08-05", ta)


if __name__ == "__main__":
    unittest.main()
