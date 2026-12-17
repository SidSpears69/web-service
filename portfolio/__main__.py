"""Run the five portfolio demos on a local HTTP server."""

import argparse
import logging
from pathlib import Path

from .server import PortfolioServer
from .storage import Storage


def main() -> None:
    """Prepare the database and enter the local serving loop."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", type=Path, default=Path(".data/portfolio.sqlite3"))
    options = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    storage = Storage(options.db)
    storage.initialize()
    with PortfolioServer(("127.0.0.1", options.port), storage) as server:
        print(f"http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
