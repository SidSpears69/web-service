"""SQLite storage and initial data for the portfolio demos."""

import json
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from typing import TypeAlias

DbRow: TypeAlias = dict[str, str | int | None]


class Storage:
    """Keep the demos' database connections scoped to each operation."""

    def __init__(self, path: Path) -> None:
        self.path = path

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.path, timeout=5)) as connection, connection:
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys = ON")
            yield connection

    def initialize(self) -> None:
        """Create missing tables and seed the public catalogues once."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as connection:
            connection.executescript(Path(__file__).with_name("schema.sql").read_text("utf-8"))
            connection.execute("BEGIN IMMEDIATE")
            if connection.execute("SELECT 1 FROM app_state WHERE key = 'seed-v1'").fetchone():
                return
            fixtures = json.loads(Path(__file__).with_name("fixtures.json").read_text("utf-8"))
            connection.executemany("INSERT INTO rental_items VALUES (?, ?, ?, ?, ?, ?)",
                                   fixtures["rental"])
            connection.executemany("INSERT INTO market_listings VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                                   fixtures["market"])
            connection.executemany("INSERT INTO workshops VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                                   fixtures["workshops"])
            connection.executemany("INSERT INTO stock VALUES (?, ?, ?, ?, ?, ?)", fixtures["stock"])
            connection.execute("INSERT INTO app_state VALUES ('seed-v1')")

    def rows(self, query: str, values: tuple[object, ...] = ()) -> list[DbRow]:
        """Read tabular data from the demos' fixed, parameterized queries."""
        with self.connect() as connection:
            return [dict(row) for row in connection.execute(query, values)]

    def create_session(self, token: str) -> None:
        """Supply every new demo visitor with an isolated repair work queue."""
        examples = [
            (token, "Ноутбук не заряжается", "Ноутбук", "Алексей М.", "new"),
            (token, "Замена аккумулятора", "Смартфон", "Полина К.", "progress"),
            (token, "Диагностика экрана", "Монитор", "Роман Д.", "progress"),
            (token, "Замена разъёма питания", "Игровая консоль", "Ирина Л.", "done"),
        ]
        with self.connect() as connection:
            connection.execute("INSERT INTO sessions VALUES (?)", (token,))
            connection.executemany(
                "INSERT INTO repair_tickets(owner, title, device, client, status) VALUES (?, ?, ?, ?, ?)",
                examples,
            )
