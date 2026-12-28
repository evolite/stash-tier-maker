"""Optional read-only check of which ranked IDs the local Stash library still has."""
import http.client
import json
import sqlite3
from contextlib import closing
from pathlib import Path


def database_path(conn):
    # Only use Stash's own connection fragment. Never accept a path or URL
    # from plugin arguments, follow a redirect, or retain session credentials.
    host = conn.get("Host")
    if host in ("0.0.0.0", "127.0.0.1", "localhost", "::", "[::]"):
        host = "127.0.0.1"
    elif host in ("::1", "[::1]"):
        host = "::1"
    else:
        return None
    headers = {"Content-Type": "application/json"}
    cookie = conn.get("SessionCookie") or {}
    if cookie.get("Name") and cookie.get("Value"):
        headers["Cookie"] = cookie["Name"] + "=" + cookie["Value"]
    if conn.get("ApiKey"):
        headers["ApiKey"] = conn["ApiKey"]
    client = http.client.HTTPSConnection if conn.get("Scheme") == "https" else http.client.HTTPConnection
    with closing(client(host, int(conn["Port"]), timeout=0.5)) as http_conn:
        query = '{"query":"{configuration{general{databasePath}}}"}'
        http_conn.request("POST", "/graphql", query, headers)
        response = http_conn.getresponse()
        if response.status != 200:
            return None
        path = Path(json.load(response)["data"]["configuration"]["general"]["databasePath"])
        return path if path.is_absolute() and path.is_file() else None


TABLES = ("scenes", "performers", "studios")


def snapshot(path, kind, context):
    """Keep the IDs that still exist in the local library, in their given order."""
    if kind not in TABLES:
        raise ValueError("Invalid board")
    ids = context["ids"]
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.1)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        # Unsupported schemas fall back to the public API.
        if db.execute("SELECT version,dirty FROM schema_migrations").fetchone() != (86, 0):
            return context
        live = set()
        for start in range(0, len(ids), 500):
            batch = ids[start:start + 500]
            params = ",".join("?" for _ in batch)
            live.update(str(row[0]) for row in db.execute(f"SELECT id FROM {kind} WHERE id IN ({params})", batch))
    return dict(context, ids=[key for key in ids if key in live], verified=True)


def verified_context(conn, kind, context):
    if not conn or not context["ids"]:
        return context
    try:
        path = database_path(conn)
        if path:
            return snapshot(path, kind, context)
    except (OSError, sqlite3.Error, http.client.HTTPException, KeyError, TypeError, ValueError):
        # A remote, unavailable or locked database must not break detail pages.
        pass
    return context
