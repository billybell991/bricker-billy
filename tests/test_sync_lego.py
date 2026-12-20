import unittest
from unittest.mock import Mock, patch

import gspread

import sync_lego


def api_error(status):
    response = Mock(status_code=status)
    response.json.return_value = {"error": {"code": status, "message": "test error"}}
    return gspread.exceptions.APIError(response)


class GoogleSheetsRetryTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(
            "os.environ",
            {"GOOGLE_SERVICE_ACCOUNT_JSON": "{}", "SPREADSHEET_ID": "test"},
        )
        self.env.start()
        self.addCleanup(self.env.stop)
        credentials = patch.object(sync_lego.Credentials, "from_service_account_info")
        credentials.start()
        self.addCleanup(credentials.stop)
        self.client = Mock()
        authorize = patch.object(sync_lego.gspread, "authorize", return_value=self.client)
        authorize.start()
        self.addCleanup(authorize.stop)
        sleep = patch.object(sync_lego.time, "sleep")
        self.sleep = sleep.start()
        self.addCleanup(sleep.stop)
        self.sheet = self.client.open_by_key.return_value.worksheet.return_value

    def test_retries_unavailable_sheet_then_returns_rows(self):
        rows = [["set"]]
        self.sheet.get_all_values.side_effect = [api_error(503), rows]

        self.assertEqual(sync_lego.get_sheet_rows(), rows)
        self.assertEqual(self.sheet.get_all_values.call_count, 2)
        self.sleep.assert_called_once()

    def test_retries_error_opening_spreadsheet(self):
        spreadsheet = self.client.open_by_key.return_value
        self.client.open_by_key.side_effect = [api_error(503), spreadsheet]
        self.sheet.get_all_values.return_value = [["set"]]

        self.assertEqual(sync_lego.get_sheet_rows(), [["set"]])
        self.assertEqual(self.client.open_by_key.call_count, 2)
        self.sleep.assert_called_once()

    def test_surfaces_error_after_retries_are_exhausted(self):
        self.sheet.get_all_values.side_effect = api_error(503)

        with self.assertRaises(gspread.exceptions.APIError):
            sync_lego.get_sheet_rows()
        self.assertEqual(self.sheet.get_all_values.call_count, 4)
        self.assertEqual(self.sleep.call_count, 3)

    def test_does_not_retry_permission_errors(self):
        self.sheet.get_all_values.side_effect = api_error(403)

        with self.assertRaises(gspread.exceptions.APIError):
            sync_lego.get_sheet_rows()
        self.assertEqual(self.sheet.get_all_values.call_count, 1)
        self.sleep.assert_not_called()


class GeminiAdCopyTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.dict("os.environ", {"GEMINI_API_KEY": "test"})
        patcher.start()
        self.addCleanup(patcher.stop)
        sync_lego._gemini_unavailable = False
        self.addCleanup(setattr, sync_lego, "_gemini_unavailable", False)

    def test_stops_calling_gemini_after_model_not_found(self):
        with patch.object(sync_lego.genai, "configure"), patch.object(
            sync_lego.genai, "GenerativeModel"
        ) as model:
            model.return_value.generate_content.side_effect = (
                sync_lego.google_exceptions.NotFound("model gone")
            )

            self.assertEqual(sync_lego.generate_ad_copy("A", "1-1", 10, 5), "")
            self.assertEqual(sync_lego.generate_ad_copy("B", "2-1", 10, 5), "")
            self.assertEqual(model.return_value.generate_content.call_count, 1)


class BrickLinkLookupTests(unittest.TestCase):
    def setUp(self):
        sync_lego._bl_resolved.clear()
        self.addCleanup(sync_lego._bl_resolved.clear)

    @staticmethod
    def response(status, avg=0.0):
        resp = Mock(status_code=status)
        resp.json.return_value = {
            "meta": {"code": 200},
            "data": {"avg_price": str(avg), "unit_quantity": 3, "min_price": "1", "max_price": "9"},
        }
        return resp

    def test_falls_back_to_gear_without_set_suffix(self):
        responses = [self.response(404), self.response(200, 12.5)]
        with patch.object(sync_lego.requests, "get", side_effect=responses) as get:
            result = sync_lego.fetch_bl_price("5007403-1", None)

        self.assertEqual(result["avg_price"], 12.5)
        self.assertIn("/items/SET/5007403-1/price", get.call_args_list[0].args[0])
        self.assertIn("/items/GEAR/5007403/price", get.call_args_list[1].args[0])

    def test_uses_used_condition_and_stock_guide_when_no_recent_sales(self):
        responses = [self.response(200, 0), self.response(200, 7.0)]
        with patch.object(sync_lego.requests, "get", side_effect=responses) as get:
            result = sync_lego.fetch_bl_price("66648-1", None, "U")

        self.assertEqual(result["avg_price"], 7.0)
        self.assertEqual(result["qty_sold"], 0)
        self.assertIn("guide_type=stock", get.call_args_list[1].args[0])
        self.assertIn("new_or_used=U", get.call_args_list[1].args[0])

    def test_alias_override_uses_listed_bricklink_number(self):
        with patch.dict(sync_lego.BL_OVERRIDES, {"6346109-1": {"type": "SET", "no": "5006293-1"}}):
            with patch.object(sync_lego.requests, "get", return_value=self.response(200, 20)) as get:
                sync_lego.fetch_bl_price("6346109-1", None)

        self.assertIn("/items/SET/5006293-1/price", get.call_args.args[0])


class ProfitTests(unittest.TestCase):
    def test_zero_cost_profit_is_full_value_without_roi(self):
        self.assertEqual(sync_lego.calc_profit_roi(0, 19.27), (0.0, 19.27))

    def test_normal_cost_gives_roi(self):
        roi, profit = sync_lego.calc_profit_roi(10, 15)
        self.assertAlmostEqual(roi, 0.5)
        self.assertEqual(profit, 5)

    def test_no_value_gives_nothing(self):
        self.assertEqual(sync_lego.calc_profit_roi(10, 0), (0.0, 0.0))


class DigestTests(unittest.TestCase):
    def sets(self, **over):
        base = {"id": "1-1_0", "set_id": "1-1", "set_number": "1", "name": "Falcon", "signal": "Hold", "roi": 45.0, "current_value": 100.0, "selling_on": ""}
        return [{**base, **over}]

    def test_nothing_notable_gives_no_digest(self):
        self.assertEqual(sync_lego.build_digest(self.sets(), self.sets(current_value=104.0), {}, 0), "")

    def test_reports_new_strong_sells_big_moves_orders_and_unlisted(self):
        previous = self.sets()
        now = self.sets(signal="Strong Sell", current_value=120.0)
        text = sync_lego.build_digest(previous, now, {}, 2)
        self.assertIn("2 BrickLink orders to pack", text)
        self.assertIn("Now Strong Sell: Falcon (#1), ROI 45%", text)
        self.assertIn("Up 20%: Falcon (#1), $100.00 to $120.00", text)
        self.assertIn("1 Strong Sell set not listed on BrickLink yet", text)

    def test_a_listing_override_counts_as_listed(self):
        text = sync_lego.build_digest(self.sets(), self.sets(signal="Strong Sell"), {"1-1_0": "BL"}, 1)
        self.assertNotIn("not listed", text)


class SetYearTests(unittest.TestCase):
    def test_looks_up_only_new_sets_up_to_the_limit(self):
        asked = []

        def lookup(set_id):
            asked.append(set_id)
            return None if set_id == "3-1" else 2020

        sets = [{"set_id": "1-1"}, {"set_id": "2-1"}, {"set_id": "3-1"}, {"set_id": "4-1"}, {"set_id": "1-1"}]
        years = sync_lego.update_set_years({"1-1": 2019}, sets, lookup, limit=2, pause=lambda _s: None)
        self.assertEqual(asked, ["2-1", "3-1"])
        self.assertEqual(years, {"1-1": 2019, "2-1": 2020})


class PriceHistoryTests(unittest.TestCase):
    def test_records_unit_value_only_when_it_changes(self):
        sets = [
            {"set_id": "75192-1", "current_value": 200.0, "qty_owned": 2},
            {"set_id": "75192-1", "current_value": 100.0, "qty_owned": 1},
            {"set_id": "75192-1", "current_value": 0, "condition": "used"},
        ]
        history = sync_lego.update_price_history({}, sets, "2026-12-01")
        self.assertEqual(history, {"75192-1|new": [["2026-12-01", 100.0]]})
        sync_lego.update_price_history(history, sets, "2026-12-02")
        self.assertEqual(len(history["75192-1|new"]), 1)
        sets[1]["current_value"] = 90.0
        sync_lego.update_price_history(history, sets[1:2], "2026-12-03")
        self.assertEqual(history["75192-1|new"][-1], ["2026-12-03", 90.0])

    def test_keeps_only_the_newest_points(self):
        history = {"1-1|new": [[f"d{i}", float(i + 1)] for i in range(sync_lego.MAX_HISTORY_POINTS)]}
        sync_lego.update_price_history(history, [{"set_id": "1-1", "current_value": 999.0}], "latest")
        self.assertEqual(len(history["1-1|new"]), sync_lego.MAX_HISTORY_POINTS)
        self.assertEqual(history["1-1|new"][-1], ["latest", 999.0])
        self.assertEqual(history["1-1|new"][0][0], "d1")


class SetNumberTests(unittest.TestCase):
    def test_minifigure_numbers_are_not_set_numbers(self):
        self.assertTrue(sync_lego.is_set_number("75877"))
        self.assertTrue(sync_lego.is_set_number("75877-1"))
        self.assertFalse(sync_lego.is_set_number("sh244"))
        self.assertFalse(sync_lego.is_set_number("col08-4"))


if __name__ == "__main__":
    unittest.main()
