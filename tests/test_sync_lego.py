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


if __name__ == "__main__":
    unittest.main()
