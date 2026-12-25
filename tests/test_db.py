import os
import tempfile
import unittest

from db import (
    clean_phone,
    clean_status,
    clean_town,
    get_outlet_monthly_units,
    init_db,
    parse_credit_days,
    parse_date,
)


class TestDataIngestion(unittest.TestCase):
    def test_clean_town_aliases(self):
        self.assertEqual(clean_town("CBE"), "Coimbatore")
        self.assertEqual(clean_town("cbe"), "Coimbatore")
        self.assertEqual(clean_town("Mdu"), "Madurai")
        self.assertEqual(clean_town("MADURAI"), "Madurai")
        self.assertEqual(clean_town("Madras"), "Chennai")
        self.assertEqual(clean_town("Nellai"), "Tirunelveli")
        self.assertEqual(clean_town("Tanjore"), "Thanjavur")
        self.assertEqual(clean_town("Tiruchirappalli"), "Trichy")
        self.assertEqual(clean_town("Tiruppur"), "Tirupur")

    def test_parse_date_formats(self):
        self.assertEqual(parse_date("22/12/2024"), "2024-12-22")
        self.assertEqual(parse_date("2020-11-17"), "2020-11-17")
        self.assertEqual(parse_date("22-Jul-21"), "2021-07-22")
        self.assertIsNone(parse_date(""))

    def test_parse_credit_days(self):
        self.assertEqual(parse_credit_days("COD"), 0)
        self.assertEqual(parse_credit_days("0"), 0)
        self.assertEqual(parse_credit_days("30 days"), 30)
        self.assertEqual(parse_credit_days("45"), 45)
        self.assertIsNone(parse_credit_days(""))

    def test_clean_phone_and_status(self):
        self.assertEqual(clean_phone("+91 88889 93434"), "8888993434")
        self.assertEqual(clean_phone("917204082411"), "7204082411")
        self.assertIsNone(clean_phone("0"))
        self.assertIsNone(clean_phone(""))
        self.assertEqual(clean_status("ACTIVE"), "Active")
        self.assertEqual(clean_status("dormant"), "Dormant")
        self.assertEqual(clean_status(""), "Unknown")

    def test_load_csvs_and_bdm_assignment(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "test.db")
            data_dir = os.path.join(os.path.dirname(__file__), "..", "data")
            conn = init_db(db_path=db_path, data_dir=data_dir)
            try:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM bdms").fetchone()[0], 12)
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM outlets").fetchone()[0], 820)
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM billing_monthly").fetchone()[0], 2142)
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM visit_log WHERE is_sample = 0").fetchone()[0], 5904)
                self.assertGreaterEqual(conn.execute("SELECT COUNT(*) FROM visit_log WHERE is_sample = 1").fetchone()[0], 3)
                # Every outlet should be assigned to a BDM by town
                unassigned = conn.execute("SELECT COUNT(*) FROM outlets WHERE bdm_code IS NULL").fetchone()[0]
                self.assertEqual(unassigned, 0)
                # Missing billing row = 0 units
                units = get_outlet_monthly_units(conn, "OA0001")
                self.assertEqual(units["2026-02"], 1)
                self.assertEqual(units["2026-03"], 1)
                self.assertEqual(units["2026-07"], 0)
            finally:
                conn.close()


if __name__ == "__main__":
    unittest.main()
