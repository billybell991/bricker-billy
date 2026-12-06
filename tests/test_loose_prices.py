import datetime
import unittest

from scripts import loose_prices as lp

NOW = datetime.datetime(2026, 12, 6, 12, 0, 0)


def ok(avg, **extra):
    return {"meta": {"code": 200}, "data": {"avg_price": str(avg), "min_price": "0.01", "max_price": "0.50", "unit_quantity": 14, **extra}}


class PriceKeyTests(unittest.TestCase):
    def test_matches_the_dashboard_key_format(self):
        self.assertEqual(lp.price_key({"type": "P", "item_no": "3001", "color_id": 5, "condition": "U"}), "P|3001|5|U")
        # minifigs have no color, whatever is stored
        self.assertEqual(lp.price_key({"type": "M", "item_no": "sw0083", "color_id": 9, "condition": "N"}), "M|sw0083|0|N")

    def test_distinct_lots_merges_duplicates_and_skips_junk(self):
        lots = [
            {"type": "P", "item_no": "3001", "color_id": 5, "condition": "U"},
            {"type": "P", "item_no": "3001", "color_id": 5, "condition": "U"},
            {"type": "P", "item_no": "3001", "color_id": 5, "condition": "N"},
            {"type": "X", "item_no": "1", "condition": "N"},
            {"type": "P", "item_no": "", "condition": "N"},
            {"type": "P", "item_no": "3001", "color_id": 5, "condition": "?"},
            "junk",
        ]
        self.assertEqual(sorted(lp.distinct_lots(lots)), ["P|3001|5|N", "P|3001|5|U"])


class UrlTests(unittest.TestCase):
    def test_part_url_has_color_and_condition(self):
        url = lp.price_url({"type": "P", "item_no": "3001", "color_id": 5, "condition": "U"}, "sold")
        self.assertIn("/items/part/3001/price", url)
        for piece in ("guide_type=sold", "new_or_used=U", "currency_code=CAD", "color_id=5"):
            self.assertIn(piece, url)

    def test_minifig_url_has_no_color(self):
        url = lp.price_url({"type": "M", "item_no": "sw0083", "color_id": 0, "condition": "N"}, "sold")
        self.assertIn("/items/minifig/sw0083/price", url)
        self.assertNotIn("color_id", url)

    def test_item_numbers_are_url_safe(self):
        url = lp.price_url({"type": "P", "item_no": "a b/c", "color_id": 1, "condition": "N"}, "sold")
        self.assertIn("/items/part/a%20b%2Fc/price", url)


class ParseTests(unittest.TestCase):
    def test_reads_summary_numbers(self):
        self.assertEqual(lp.parse_price(ok("0.1234")), {"avg": 0.1234, "min": 0.01, "max": 0.5, "qty_sold": 14})

    def test_no_data_or_errors_are_none(self):
        self.assertIsNone(lp.parse_price(ok("0")))
        self.assertIsNone(lp.parse_price({"meta": {"code": 400}}))
        self.assertIsNone(lp.parse_price({}))


class FetchTests(unittest.TestCase):
    LOT = {"type": "P", "item_no": "3001", "color_id": 5, "condition": "U"}

    def test_prefers_sold_then_falls_back_to_stock_then_none(self):
        calls = []

        def sold_ok(url):
            calls.append(url)
            return ok("0.20")

        self.assertEqual(lp.fetch_price(self.LOT, sold_ok, NOW)["source"], "sold")
        self.assertEqual(len(calls), 1)

        def only_stock(url):
            return ok("0.30") if "guide_type=stock" in url else ok("0")

        entry = lp.fetch_price(self.LOT, only_stock, NOW)
        self.assertEqual((entry["source"], entry["avg"], entry["qty_sold"]), ("stock", 0.3, 0))

        entry = lp.fetch_price(self.LOT, lambda url: ok("0"), NOW)
        self.assertEqual((entry["source"], entry["avg"]), ("none", 0))


class RefreshTests(unittest.TestCase):
    def lots(self):
        return [
            {"type": "P", "item_no": "3001", "color_id": 5, "condition": "U"},
            {"type": "P", "item_no": "3002", "color_id": 5, "condition": "U"},
        ]

    def test_only_fetches_missing_or_stale_and_prunes_removed_parts(self):
        fresh = {"avg": 1, "source": "sold", "updated": (NOW - datetime.timedelta(days=1)).isoformat()}
        old = {"avg": 1, "source": "sold", "updated": (NOW - datetime.timedelta(days=30)).isoformat()}
        existing = {"P|3001|5|U": fresh, "P|3002|5|U": old, "P|9999|1|N": fresh}
        asked = []

        def get_json(url):
            asked.append(url)
            return ok("2.00")

        items, fetched, failed = lp.refresh_prices(self.lots(), existing, get_json, NOW, sleep=lambda s: None)
        self.assertEqual((fetched, failed), (1, 0))
        self.assertEqual(len(asked), 1)
        self.assertIn("/3002/", asked[0])
        self.assertEqual(items["P|3001|5|U"], fresh)
        self.assertEqual(items["P|3002|5|U"]["avg"], 2.0)
        self.assertNotIn("P|9999|1|N", items)

    def test_force_refetches_everything(self):
        existing = {"P|3001|5|U": {"avg": 1, "source": "sold", "updated": NOW.isoformat()}}
        items, fetched, _ = lp.refresh_prices(self.lots(), existing, lambda url: ok("3.00"), NOW, force=True, sleep=lambda s: None)
        self.assertEqual(fetched, 2)

    def test_a_failure_keeps_the_old_price_and_does_not_stop_the_rest(self):
        old = {"avg": 9, "source": "sold", "updated": (NOW - datetime.timedelta(days=30)).isoformat()}

        def flaky(url):
            if "/3001/" in url:
                raise RuntimeError("boom")
            return ok("2.00")

        items, fetched, failed = lp.refresh_prices(self.lots(), {"P|3001|5|U": old}, flaky, NOW, sleep=lambda s: None)
        self.assertEqual((fetched, failed), (1, 1))
        self.assertEqual(items["P|3001|5|U"]["avg"], 9)
        self.assertEqual(items["P|3002|5|U"]["avg"], 2.0)


if __name__ == "__main__":
    unittest.main()
