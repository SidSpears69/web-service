PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY);

CREATE TABLE IF NOT EXISTS rental_items (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
    price INTEGER NOT NULL, detail TEXT NOT NULL, code TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rentals (
    id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(token),
    item_id INTEGER NOT NULL REFERENCES rental_items(id),
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, total INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS market_listings (
    id INTEGER PRIMARY KEY, owner TEXT REFERENCES sessions(token),
    title TEXT NOT NULL, category TEXT NOT NULL, district TEXT NOT NULL,
    price INTEGER NOT NULL, detail TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS workshops (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
    time_label TEXT NOT NULL, coach TEXT NOT NULL, price INTEGER NOT NULL,
    capacity INTEGER NOT NULL, taken INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workshop_bookings (
    owner TEXT NOT NULL REFERENCES sessions(token),
    event_id INTEGER NOT NULL REFERENCES workshops(id),
    PRIMARY KEY (owner, event_id)
);

CREATE TABLE IF NOT EXISTS repair_tickets (
    id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(token),
    title TEXT NOT NULL, device TEXT NOT NULL, client TEXT NOT NULL, status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock (
    sku TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
    stock INTEGER NOT NULL CHECK (stock >= 0), price INTEGER NOT NULL CHECK (price >= 0),
    unit TEXT NOT NULL
);
