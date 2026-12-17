"""Loopback HTTP entry point and JSON routes for the portfolio demos."""

import json
import logging
import secrets
import sqlite3
from collections.abc import Callable
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socket import socket
from typing import cast
from urllib.parse import urlsplit

from .features import Market, Payload, Rental, Repairs, RequestError, Wholesale, Workshops
from .storage import Storage

WEB_ROOT = Path(__file__).with_name("static")
DEMOS = {"rental", "market", "workshops", "repair", "wholesale"}
FILES = {
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/ui.js": ("ui.js", "text/javascript; charset=utf-8"),
    "/portfolio-photos.png": ("portfolio-photos.png", "image/png"),
}
LOGGER = logging.getLogger(__name__)


class PortfolioServer(ThreadingHTTPServer):
    """Serve portfolio features only on the local interface."""

    def __init__(self, address: tuple[str, int], storage: Storage) -> None:
        super().__init__(address, PortfolioRequest)
        self.storage = storage
        rental, market = Rental(storage), Market(storage)
        workshops, repair, wholesale = Workshops(storage), Repairs(storage), Wholesale(storage)
        self.read_routes: dict[str, Callable[[str], object]] = {
            "/api/rental": rental.catalogue,
            "/api/market": market.catalogue,
            "/api/workshops": workshops.schedule,
            "/api/repair": repair.queue,
            "/api/wholesale": wholesale.catalogue,
        }
        self.write_routes: dict[str, Callable[[str, Payload], None]] = {
            "/api/rental/book": rental.book,
            "/api/market/save": market.save,
            "/api/market/toggle": market.toggle,
            "/api/workshops/reserve": workshops.reserve,
            "/api/workshops/cancel": workshops.cancel,
            "/api/repair/create": repair.create,
            "/api/repair/advance": repair.advance,
            "/api/wholesale/import": wholesale.import_csv,
        }
        self.wholesale = wholesale


class PortfolioRequest(BaseHTTPRequestHandler):
    """Dispatch one request and keep transport concerns at the HTTP boundary."""

    def __init__(
        self, request: socket, client_address: tuple[str, int], server: ThreadingHTTPServer
    ) -> None:
        super().__init__(request, client_address, server)

    @property
    def app(self) -> PortfolioServer:
        return cast(PortfolioServer, self.server)

    def log_message(self, message_format: str, *args: object) -> None:
        LOGGER.info("%s", message_format % args)

    def reply(self, body: bytes, kind: str, status: int = 200,
              headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        for label, value in (headers or {}).items():
            self.send_header(label, value)
        self.end_headers()
        self.wfile.write(body)

    def json_reply(self, data: object, status: int = 200,
                   headers: dict[str, str] | None = None) -> None:
        self.reply(json.dumps(data, ensure_ascii=False).encode(), "application/json; charset=utf-8",
                   status, headers)

    def session(self) -> tuple[str, dict[str, str]]:
        try:
            cookies: SimpleCookie[str] = SimpleCookie(self.headers.get("Cookie", ""))
            token = cookies.get("portfolio_demo")
        except CookieError:
            token = None
        if token and self.app.storage.rows("SELECT 1 FROM sessions WHERE token = ?", (token.value,)):
            return token.value, {}
        new_token = secrets.token_urlsafe(24)
        self.app.storage.create_session(new_token)
        return new_token, {"Set-Cookie": f"portfolio_demo={new_token}; Path=/; HttpOnly; SameSite=Strict"}

    def json_payload(self) -> Payload:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 1 <= length <= 32000:
                raise ValueError
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError
        except (ValueError, UnicodeDecodeError):
            raise RequestError("Не удалось прочитать данные формы.") from None
        return data

    def validate_host(self) -> None:
        valid = f"127.0.0.1:{self.app.server_port}"
        if self.headers.get("Host") != valid:
            raise RequestError("Откройте демо по адресу, указанному при запуске.", 403)
        origin = self.headers.get("Origin")
        if origin and origin != f"http://{valid}":
            raise RequestError("Форму можно отправить только из самого демо.", 403)

    def dispatch(self, write: bool) -> None:
        headers: dict[str, str] = {}
        try:
            self.validate_host()
            path = urlsplit(self.path).path.rstrip("/") or "/"
            if not write and path in FILES:
                name, kind = FILES[path]
                self.reply((WEB_ROOT / name).read_bytes(), kind)
                return
            if not write and (path == "/" or path.lstrip("/") in DEMOS):
                self.reply((WEB_ROOT / "index.html").read_bytes(), "text/html; charset=utf-8")
                return
            if not write and path == "/api/wholesale/export.csv":
                self.reply(self.app.wholesale.export_csv(), "text/csv; charset=utf-8", headers={
                    "Content-Disposition": 'attachment; filename="portfolio-stock.csv"',
                })
                return
            if not write and path in self.app.read_routes:
                token, headers = self.session()
                self.json_reply(self.app.read_routes[path](token), headers=headers)
                return
            if write and path in self.app.write_routes:
                payload = self.json_payload()
                token, headers = self.session()
                self.app.write_routes[path](token, payload)
                self.json_reply({"ok": True}, headers=headers)
                return
            raise RequestError("Такой страницы нет.", 404)
        except RequestError as error:
            self.json_reply({"error": str(error)}, error.status, headers)
        except sqlite3.OperationalError:
            LOGGER.warning("Database operation could not finish", exc_info=True)
            self.json_reply({"error": "Данные временно недоступны. Повторите попытку."}, 503)
        except OSError:
            LOGGER.warning("Request could not finish", exc_info=True)

    # noinspection PyPep8Naming
    def do_GET(self) -> None:
        self.dispatch(write=False)

    # noinspection PyPep8Naming
    def do_POST(self) -> None:
        self.dispatch(write=True)
