import unittest

from ranking import (
    build_plain_reason,
    compute_drop,
    compute_usual,
    rank_shops_for_bdm,
)


class TestRanking(unittest.TestCase):
    def test_usual_best_three_of_five(self):
        # Feb=9, Mar=11, Apr=21, May=9, Jun=6 -> best 3 are 21, 11, 9 -> avg = 41/3 = 13.666...
        units = {
            "2026-02": 9,
            "2026-03": 11,
            "2026-04": 21,
            "2026-05": 9,
            "2026-06": 6,
            "2026-07": 0,
        }
        self.assertAlmostEqual(compute_usual(units), 41 / 3.0, places=4)
        self.assertAlmostEqual(compute_drop(units), 41 / 3.0, places=4)

    def test_missing_months_treated_as_zero(self):
        units = {"2026-04": 12}
        # Best 3 of [0, 0, 12, 0, 0] -> 12, 0, 0 -> avg = 4.0
        self.assertEqual(compute_usual(units), 4.0)
        self.assertEqual(compute_drop(units), 4.0)

    def test_rank_orders_by_usual_minus_july_and_limits_to_7(self):
        shops = []
        for i in range(10):
            shops.append(
                {
                    "outlet_code": f"OA{i:04d}",
                    "units_by_month": {
                        "2026-02": i * 3,
                        "2026-03": i * 3,
                        "2026-04": i * 3,
                        "2026-07": 0,
                    },
                }
            )
        # Add one shop with high usual AND high July (so small drop)
        shops.append(
            {
                "outlet_code": "OA9999",
                "units_by_month": {
                    "2026-02": 30,
                    "2026-03": 30,
                    "2026-04": 30,
                    "2026-07": 29,
                },
            }
        )
        ranked = rank_shops_for_bdm(shops, limit=7)
        self.assertEqual(len(ranked), 7)
        self.assertEqual(ranked[0]["outlet_code"], "OA0009")
        self.assertEqual(ranked[0]["drop"], 27.0)
        # OA9999 has drop=1.0, should not be in top 7
        self.assertNotIn("OA9999", [s["outlet_code"] for s in ranked])

    def test_plain_reason(self):
        units = {
            "2026-02": 9,
            "2026-03": 11,
            "2026-04": 21,
            "2026-05": 9,
            "2026-06": 6,
            "2026-07": 0,
        }
        reason = build_plain_reason(units, compute_usual(units), 0)
        self.assertIn("21 in Apr", reason)
        self.assertIn("0 in July", reason)


if __name__ == "__main__":
    unittest.main()
