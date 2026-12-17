"""Exercise the normal HTTP entry points on isolated demo data."""

import json
import tempfile
import threading
import unittest
from datetime import date, timedelta
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

from portfolio.server import PortfolioServer
from portfolio.storage import Storage


class WorkflowTests(unittest.TestCase):
    def setUp(self) -> None:
        scratch = Path(".data")
        scratch.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=scratch, suffix=".sqlite3", delete=False) as file:
            path = Path(file.name)
        self.addCleanup(path.unlink, missing_ok=True)
        storage = Storage(path)
        storage.initialize()
        self.server = PortfolioServer(("127.0.0.1", 0), storage)
        worker = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02})
        worker.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(worker.join, 3)
        self.addCleanup(self.server.shutdown)
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.client = build_opener(HTTPCookieProcessor(CookieJar()))

    def send(self, path: str, payload: dict[str, object] | None = None):
        data = json.dumps(payload).encode() if payload is not None else None
        headers = {"Content-Type": "application/json"} if payload is not None else {}
        request = Request(self.base + path, data=data, headers=headers)
        with self.client.open(request, timeout=3) as response:
            return json.loads(response.read())

    def test_public_demo_pages_and_static_assets_open(self) -> None:
        for path in ("/", "/rental/", "/market/", "/workshops/", "/repair/", "/wholesale/"):
            with self.subTest(path=path), self.client.open(self.base + path, timeout=3) as response:
                self.assertIn(b'id="app"', response.read())
        with self.client.open(self.base + "/ui.js", timeout=3) as response:
            self.assertIn(b"rentalPage", response.read())

    def test_rental_with_valid_dates_is_saved_at_daily_rate(self) -> None:
        start = date.today() + timedelta(days=1)
        end = start + timedelta(days=2)

        self.send("/api/rental/book", {"id": 1, "start": start.isoformat(), "end": end.isoformat()})
        bookings = self.send("/api/rental")["bookings"]

        self.assertEqual(len(bookings), 1)
        self.assertEqual(bookings[0]["total"], 1950)
        self.assertEqual(bookings[0]["end_date"], end.isoformat())

    def test_rental_overlapping_dates_keep_first_booking(self) -> None:
        tomorrow = (date.today() + timedelta(days=1)).isoformat()
        booking = {"id": 1, "start": tomorrow, "end": tomorrow}
        self.send("/api/rental/book", booking)

        with self.assertRaises(HTTPError) as failure:
            self.send("/api/rental/book", booking)

        self.assertEqual(failure.exception.code, 409)
        failure.exception.close()
        self.assertEqual(len(self.send("/api/rental")["bookings"]), 1)

    def test_market_edit_and_archive_follow_owner_session(self) -> None:
        item = {"title": "Полка", "category": "Мебель", "district": "Сокол", "price": 500,
                "detail": "Деревянная полка"}
        self.send("/api/market/save", item)
        created = next(x for x in self.send("/api/market")["listings"] if x["mine"])

        self.send("/api/market/save", {**item, "id": created["id"], "price": 400})
        self.send("/api/market/toggle", {"id": created["id"]})

        updated = next(x for x in self.send("/api/market")["listings"] if x["mine"])
        self.assertEqual((updated["price"], updated["published"]), (400, 0))
        self.client = build_opener(HTTPCookieProcessor(CookieJar()))
        self.assertNotIn(created["id"], [x["id"] for x in self.send("/api/market")["listings"]])
        with self.assertRaises(HTTPError) as failure:
            self.send("/api/market/save", {**item, "id": created["id"]})
        self.assertEqual(failure.exception.code, 404)
        failure.exception.close()

    def test_reservation_reduces_available_workshop_places(self) -> None:
        before = self.send("/api/workshops")["events"][0]

        self.send("/api/workshops/reserve", {"id": before["id"]})

        after = self.send("/api/workshops")["events"][0]
        self.assertEqual((after["free"], after["booked"]), (before["free"] - 1, 1))
        self.send("/api/workshops/cancel", {"id": before["id"]})
        self.assertEqual(self.send("/api/workshops")["events"][0], before)

    def test_stale_repair_action_cannot_advance_twice(self) -> None:
        self.send("/api/repair/create", {"title": "Не включается", "client": "Демо",
                                         "device": "Ноутбук"})
        ticket = self.send("/api/repair")["tickets"][0]
        action = {"id": ticket["id"], "status": "new"}

        self.send("/api/repair/advance", action)
        with self.assertRaises(HTTPError) as failure:
            self.send("/api/repair/advance", action)

        self.assertEqual(failure.exception.code, 409)
        failure.exception.close()
        self.assertEqual(self.send("/api/repair")["tickets"][0]["status"], "progress")

    def test_invalid_csv_leaves_earlier_rows_unmodified(self) -> None:
        columns = "sku;title;category;stock;price;unit\n"
        valid_row = "PL-101;Короб архивный А4;Упаковка;310;92;шт.\n"
        before = self.send("/api/wholesale")["stock"][0]

        with self.assertRaises(HTTPError) as failure:
            self.send("/api/wholesale/import", {"csv": columns + valid_row +
                       "PL-1;Коробка;Упаковка;ошибка;2;шт.\n"})

        self.assertEqual(failure.exception.code, 400)
        failure.exception.close()
        self.assertEqual(self.send("/api/wholesale")["stock"][0], before)
        self.send("/api/wholesale/import", {"csv": columns + valid_row})
        with self.client.open(self.base + "/api/wholesale/export.csv", timeout=3) as export:
            self.assertIn("Упаковка;310;92", export.read().decode("utf-8-sig"))

    def test_csv_with_extra_column_is_rejected(self) -> None:
        csv = "sku;title;category;stock;price;unit\nPL-1;Коробка;Упаковка;1;2;шт.;лишнее\n"

        with self.assertRaises(HTTPError) as failure:
            self.send("/api/wholesale/import", {"csv": csv})

        self.assertEqual(failure.exception.code, 400)
        failure.exception.close()
