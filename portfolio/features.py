"""Validate input and implement the five independent demo workflows."""

import csv
import io
from collections.abc import Mapping
from datetime import date
from enum import StrEnum

from .storage import DbRow, Storage


class RequestError(ValueError):
    """An invalid request the visitor can correct."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


class RepairStatus(StrEnum):
    NEW = "new"
    IN_PROGRESS = "progress"
    DONE = "done"


Payload = Mapping[str, object]


def text_field(data: Payload, key: str, label: str, limit: int = 100) -> str:
    value = data.get(key)
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
        raise RequestError(f"Заполните поле «{label}» (до {limit} символов).")
    return value.strip()


def number(data: Payload, key: str, label: str, minimum: int, maximum: int) -> int:
    value = data.get(key)
    try:
        if isinstance(value, int) and type(value) is int:
            parsed = value
        elif isinstance(value, str) and value.isdecimal() and len(value) <= 10:
            parsed = int(value)
        else:
            raise ValueError
    except ValueError:
        raise RequestError(f"Укажите целое число в поле «{label}».") from None
    if not minimum <= parsed <= maximum:
        raise RequestError(f"В поле «{label}» допустимо число от {minimum} до {maximum}.")
    return parsed


class Rental:
    def __init__(self, storage: Storage) -> None:
        self.storage = storage

    def catalogue(self, owner: str) -> dict[str, list[DbRow]]:
        items = self.storage.rows("SELECT * FROM rental_items ORDER BY id")
        bookings = self.storage.rows(
            """SELECT r.id, i.title, r.start_date, r.end_date, r.total
               FROM rentals r JOIN rental_items i ON i.id = r.item_id
               WHERE r.owner = ? ORDER BY r.id DESC""",
            (owner,),
        )
        return {"items": items, "bookings": bookings}

    def book(self, owner: str, data: Payload) -> None:
        item = number(data, "id", "Инструмент", 1, 9999)
        try:
            start = date.fromisoformat(text_field(data, "start", "Дата начала", 10))
            end = date.fromisoformat(text_field(data, "end", "Дата окончания", 10))
        except ValueError:
            raise RequestError("Укажите даты аренды в календаре.") from None
        days = (end - start).days + 1
        if start < date.today() or not 1 <= days <= 14:
            raise RequestError("Выберите от 1 до 14 дней аренды, начиная с сегодняшнего дня.")
        with self.storage.connect() as db:
            inserted = db.execute(
                """INSERT INTO rentals(owner, item_id, start_date, end_date, total)
                   SELECT ?, id, ?, ?, price * ? FROM rental_items WHERE id = ?
                   AND NOT EXISTS (SELECT 1 FROM rentals WHERE item_id = ?
                                   AND start_date <= ? AND end_date >= ?)""",
                (owner, start.isoformat(), end.isoformat(), days, item, item,
                 end.isoformat(), start.isoformat()),
            )
            if not inserted.rowcount:
                raise RequestError("Инструмент недоступен на эти даты.", 409)


class Market:
    def __init__(self, storage: Storage) -> None:
        self.storage = storage

    def catalogue(self, owner: str) -> dict[str, list[DbRow]]:
        listings = self.storage.rows(
            """SELECT id, title, category, district, price, detail, published,
                      CASE WHEN owner = ? THEN 1 ELSE 0 END AS mine
               FROM market_listings WHERE published = 1 OR owner = ? ORDER BY id DESC""",
            (owner, owner),
        )
        return {"listings": listings}

    def save(self, owner: str, data: Payload) -> None:
        values = (
            text_field(data, "title", "Название", 65),
            text_field(data, "category", "Категория", 30),
            text_field(data, "district", "Район", 35),
            number(data, "price", "Цена", 0, 10000000),
            text_field(data, "detail", "Описание", 240),
        )
        with self.storage.connect() as db:
            if not data.get("id"):
                db.execute(
                    """INSERT INTO market_listings(owner, title, category, district, price, detail)
                       VALUES (?, ?, ?, ?, ?, ?)""", (owner, *values)
                )
                return
            changed = db.execute(
                """UPDATE market_listings SET title = ?, category = ?, district = ?, price = ?,
                   detail = ? WHERE id = ? AND owner = ?""",
                (*values, number(data, "id", "Объявление", 1, 1000000), owner),
            )
            if not changed.rowcount:
                raise RequestError("Объявление недоступно для редактирования.", 404)

    def toggle(self, owner: str, data: Payload) -> None:
        listing = number(data, "id", "Объявление", 1, 1000000)
        with self.storage.connect() as db:
            changed = db.execute(
                "UPDATE market_listings SET published = 1 - published WHERE id = ? AND owner = ?",
                (listing, owner),
            )
            if not changed.rowcount:
                raise RequestError("Объявление недоступно для редактирования.", 404)


class Workshops:
    def __init__(self, storage: Storage) -> None:
        self.storage = storage

    def schedule(self, owner: str) -> dict[str, list[DbRow]]:
        events = self.storage.rows(
            """SELECT w.id, w.title, w.category, w.time_label, w.coach, w.price, w.capacity,
                      w.capacity - w.taken - COUNT(b.owner) AS free,
                      MAX(CASE WHEN b.owner = ? THEN 1 ELSE 0 END) AS booked
               FROM workshops w LEFT JOIN workshop_bookings b ON b.event_id = w.id
               GROUP BY w.id ORDER BY w.id""",
            (owner,),
        )
        return {"events": events}

    def reserve(self, owner: str, data: Payload) -> None:
        event = number(data, "id", "Занятие", 1, 10000)
        with self.storage.connect() as db:
            inserted = db.execute(
                """INSERT OR IGNORE INTO workshop_bookings(owner, event_id)
                   SELECT ?, w.id FROM workshops w WHERE w.id = ? AND
                   w.taken + (SELECT COUNT(*) FROM workshop_bookings b WHERE b.event_id = w.id)
                   < w.capacity""",
                (owner, event),
            )
            if not inserted.rowcount:
                raise RequestError("Свободных мест нет или вы уже записаны.", 409)

    def cancel(self, owner: str, data: Payload) -> None:
        event = number(data, "id", "Занятие", 1, 10000)
        with self.storage.connect() as db:
            db.execute("DELETE FROM workshop_bookings WHERE owner = ? AND event_id = ?",
                       (owner, event))


class Repairs:
    next_status = {RepairStatus.NEW: RepairStatus.IN_PROGRESS,
                   RepairStatus.IN_PROGRESS: RepairStatus.DONE}

    def __init__(self, storage: Storage) -> None:
        self.storage = storage

    def queue(self, owner: str) -> dict[str, list[DbRow]]:
        tickets = self.storage.rows(
            "SELECT id, title, device, client, status FROM repair_tickets WHERE owner = ? ORDER BY id DESC",
            (owner,),
        )
        return {"tickets": tickets}

    def create(self, owner: str, data: Payload) -> None:
        with self.storage.connect() as db:
            db.execute(
                "INSERT INTO repair_tickets(owner, title, device, client, status) VALUES (?, ?, ?, ?, ?)",
                (owner, text_field(data, "title", "Проблема"),
                 text_field(data, "device", "Устройство", 40),
                 text_field(data, "client", "Имя клиента", 40), RepairStatus.NEW),
            )

    def advance(self, owner: str, data: Payload) -> None:
        ticket = number(data, "id", "Заявка", 1, 1000000)
        try:
            current = RepairStatus(text_field(data, "status", "Текущий статус", 12))
        except ValueError:
            raise RequestError("Состояние заявки изменилось. Обновите список.", 409) from None
        following = self.next_status.get(current)
        if following is None:
            raise RequestError("Работа по заявке уже завершена.", 409)
        with self.storage.connect() as db:
            changed = db.execute(
                "UPDATE repair_tickets SET status = ? WHERE id = ? AND owner = ? AND status = ?",
                (following, ticket, owner, current),
            )
            if not changed.rowcount:
                raise RequestError("Заявка изменилась или недоступна.", 409)


class Wholesale:
    columns = ("sku", "title", "category", "stock", "price", "unit")

    def __init__(self, storage: Storage) -> None:
        self.storage = storage

    def catalogue(self, _owner: str) -> dict[str, list[DbRow]]:
        return {"stock": self.storage.rows("SELECT * FROM stock ORDER BY sku")}

    def import_csv(self, _owner: str, data: Payload) -> None:
        raw = text_field(data, "csv", "Файл CSV", 18000).lstrip("\ufeff")
        reader = csv.reader(io.StringIO(raw), delimiter=";", strict=True)
        records: list[tuple[str, str, str, int, int, str]] = []
        try:
            if tuple(next(reader, ())) != self.columns:
                raise RequestError("Столбцы CSV должны быть такими же, как в файле выгрузки.")
            for fields in reader:
                if not fields:
                    continue
                if len(fields) > len(self.columns) or len(records) >= 100:
                    raise RequestError("Ожидается до 100 строк с шестью столбцами в каждой.")
                row = dict(zip(self.columns, fields))
                records.append((text_field(row, "sku", "Артикул", 24),
                                text_field(row, "title", "Название", 80),
                                text_field(row, "category", "Категория", 40),
                                number(row, "stock", "Остаток", 0, 1000000),
                                number(row, "price", "Цена", 0, 10000000),
                                text_field(row, "unit", "Единица", 15)))
        except csv.Error as error:
            raise RequestError("Не удалось прочитать файл CSV.") from error
        if not records or len({row[0] for row in records}) != len(records):
            raise RequestError("Нужна хотя бы одна строка. Артикулы должны быть уникальными.")
        with self.storage.connect() as db:
            db.executemany(
                """INSERT INTO stock VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(sku) DO UPDATE SET
                   title = excluded.title, category = excluded.category, stock = excluded.stock,
                   price = excluded.price, unit = excluded.unit""",
                records,
            )

    def export_csv(self) -> bytes:
        out = io.StringIO(newline="")
        writer = csv.writer(out, delimiter=";")
        writer.writerow(self.columns)
        for row in self.storage.rows("SELECT * FROM stock ORDER BY sku"):
            # Keep custom labels as text when the exported file opens in a spreadsheet.
            values = [row[column] for column in self.columns]
            writer.writerow([f"'{value}" if isinstance(value, str) and value.startswith(
                ("=", "+", "-", "@", "\t", "\r")) else value for value in values])
        return out.getvalue().encode("utf-8-sig")
