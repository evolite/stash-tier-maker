"""Tier Maker persistence. Stash owns library records."""
import json
import math
import random
import re
import sqlite3
import threading
import uuid
from bisect import bisect_left
from collections import Counter
from contextlib import closing
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
BATCH = 25
GAP = 1 << 32
COMMON_SORTS = {"o_counter", "play_count", "play_duration", "rating", "created_at"}
SORTS = {
    "scenes": COMMON_SORTS | {"title", "date", "last_played_at"},
    "performers": COMMON_SORTS | {"name", "scenes_count"},
    "studios": {"name", "scenes_count", "performer_count", "child_count", "o_counter", "rating", "created_at"},
}
# Each tier keeps its floor, as a rating100; its band ends where the tier above begins.
FLOORS = {"S+": 95, "S": 90, "A": 80, "B": 70, "C": 60, "D": 50, "F": 40}
DEFAULTS = [
    dict(id=name, name=name, color=color, low=FLOORS[name])
    for name, color in zip("SABCDF",
        ("#ff8282", "#ffb77a", "#ffe083", "#bdea8a", "#75d9a1", "#83c6fa"))
]
# Lists can be ranked too. Here a tier's floor is a list's strength, in percent.
LIST_DEFAULTS = [dict(tier, low=low) for tier, low in zip(DEFAULTS, (85, 70, 55, 40, 25, 10))]
# The strength of a list left unplaced while others have been placed.
UNPLACED = 60
SCHEMA = """
CREATE TABLE IF NOT EXISTS boards(kind TEXT PRIMARY KEY, rev INTEGER, tiers TEXT, history TEXT);
CREATE TABLE IF NOT EXISTS placements(
 kind TEXT, view TEXT, item TEXT, tier TEXT, pos INTEGER, PRIMARY KEY(kind,view,item));
CREATE INDEX IF NOT EXISTS ordering ON placements(kind,view,tier,pos);
CREATE INDEX IF NOT EXISTS by_item ON placements(kind,item);
CREATE TABLE IF NOT EXISTS inactive_placements(kind TEXT, item TEXT, PRIMARY KEY(kind,item));
CREATE VIEW IF NOT EXISTS active_placements AS
 SELECT p.* FROM placements p WHERE NOT EXISTS (
   SELECT 1 FROM inactive_placements i WHERE i.kind=p.kind AND i.item=p.item);
-- Lists that hold a copy of another list and still have to drop what their
-- filters do not match. Only Stash can tell, so it happens on first open.
CREATE TABLE IF NOT EXISTS unpruned(view TEXT PRIMARY KEY, kind TEXT);
CREATE TABLE IF NOT EXISTS folders(id TEXT PRIMARY KEY, kind TEXT, name TEXT, parent TEXT);
CREATE TABLE IF NOT EXISTS views(id TEXT PRIMARY KEY, kind TEXT, name TEXT, filters TEXT, folder TEXT);
CREATE TABLE IF NOT EXISTS sessions(
 kind TEXT, view TEXT, signature TEXT, generation INTEGER, hand TEXT, bag TEXT, deferred TEXT,
 PRIMARY KEY(kind,view));
CREATE TABLE IF NOT EXISTS candidate_orders(
 kind TEXT, view TEXT, ordering TEXT, PRIMARY KEY(kind,view));
CREATE TABLE IF NOT EXISTS skip_history(
 kind TEXT, view TEXT, steps TEXT, PRIMARY KEY(kind,view));
CREATE TABLE IF NOT EXISTS list_boards(kind TEXT PRIMARY KEY, tiers TEXT);
CREATE TABLE IF NOT EXISTS list_ranks(
 kind TEXT, view TEXT, tier TEXT, pos INTEGER, PRIMARY KEY(kind,view));
PRAGMA user_version=2;
"""


def encode(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


# The built-in list of everything no saved list matches.
REST = "rest"

def need(condition, message):
    if not condition:
        raise ValueError(message)


def name(value):
    need(isinstance(value, str) and 0 < len(value.strip()) <= 120, "Use a name of 1–120 characters.")
    return value.strip()


def item(value):
    value = str(value)
    need(0 < len(value) <= 19 and value[0] != "0" and value.isascii() and value.isdecimal(), "Invalid library ID.")
    return value


def validate_tiers(rows):
    need(isinstance(rows, list) and 1 <= len(rows) <= 100, "Use between 1 and 100 tiers.")
    result, seen = [], set()
    for row in rows:
        key, color = row["id"], row["color"]
        need(re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", key) and key not in seen, "Invalid tier ID.")
        need(re.fullmatch(r"#[a-fA-F0-9]{6}", color), "Invalid tier color.")
        seen.add(key)
        low, ceiling = row.get("low"), result[-1]["low"] if result else 100
        need(type(low) is int and 0 <= low < ceiling, "Each tier's cut-off must be below the one above it.")
        result.append(dict(id=key, color=color, name=name(row["name"]), low=low))
    return result


def with_floors(tiers):
    """Bands for a board saved before tiers had them: the usual cut-offs for the
    usual names, otherwise an even split."""
    floors = [FLOORS.get(tier["name"]) for tier in tiers]
    if None in floors or any(a <= b for a, b in zip(floors, floors[1:])):
        floors = [100 * (len(tiers) - 1 - i) // len(tiers) for i in range(len(tiers))]
    return [dict(tier, low=low) for tier, low in zip(tiers, floors)]


def rating(value):
    """A point on the rating100 scale. Halves round up."""
    return max(1, min(100, math.floor(value + 0.5 + 1e-9)))


class PlacementCheck(NamedTuple):
    rev: int
    missing: set
    returning: set

    def verify(self, conn, kind):
        from rank_snapshot import verified_context
        result = verified_context(conn, kind, dict(ids=list(self.missing | self.returning)))
        if not result.get("verified"):  # Unavailable library or unsupported schema.
            return None
        live = set(result["ids"])
        missing, returning = self.missing - live, self.returning & live
        if missing or returning:
            return PlacementCheck(self.rev, missing, returning)


class Store:
    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, timeout=12, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        need(self.db.execute("PRAGMA user_version").fetchone()[0] in (0, 1, 2), "Unsupported database version.")
        self.upgrade(path)
        self.db.executescript(SCHEMA)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if "parent" not in {row["name"] for row in self.db.execute("PRAGMA table_info(folders)")}:
                self.db.execute("ALTER TABLE folders ADD COLUMN parent TEXT")
            for kind in SORTS:
                self.db.execute("INSERT OR IGNORE INTO boards VALUES (?,0,?,'[]')", (kind, encode(DEFAULTS)))
            for kind, tiers in self.db.execute("SELECT kind,tiers FROM boards").fetchall():
                tiers = json.loads(tiers)
                if any("low" not in tier for tier in tiers):
                    self.db.execute("UPDATE boards SET tiers=? WHERE kind=?", (encode(with_floors(tiers)), kind))
        self.release_all(path)
        self.lock = threading.Lock()

    def release_all(self, path):
        """"All" is calculated from the lists. A ranking made on it moves to a list."""
        kinds = [r[0] for r in self.db.execute("SELECT DISTINCT kind FROM placements WHERE view='all'")]
        if not kinds:
            return
        backup = path.with_name(path.name + ".all-backup")
        if not backup.exists():
            with closing(sqlite3.connect(backup)) as copy:
                self.db.backup(copy)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            for kind in kinds:
                ident = uuid.uuid4().hex
                self.db.execute("INSERT INTO views VALUES(?,?,'General','{}',NULL)", (ident, kind))
                for table in ("placements", "candidate_orders"):
                    self.db.execute(f"UPDATE {table} SET view=? WHERE kind=? AND view='all'", (ident, kind))
                for table in ("sessions", "skip_history"):
                    self.db.execute(f"DELETE FROM {table} WHERE kind=? AND view='all'", (kind,))
                history = json.loads(self.db.execute("SELECT history FROM boards WHERE kind=?", (kind,)).fetchone()[0])
                for step in history:
                    if step.get("view", "all") == "all":
                        step["view"] = ident
                self.db.execute("UPDATE boards SET history=? WHERE kind=?", (encode(history), kind))

    def upgrade(self, path):
        """Move the single shared ranking into per-list placements."""
        columns = {row["name"] for row in self.db.execute("PRAGMA table_info(placements)")}
        if not columns or "view" in columns:
            return
        backup = path.with_name(path.name + ".v1-backup")
        if not backup.exists():
            with closing(sqlite3.connect(backup)) as copy:
                self.db.backup(copy)
        # One script, one transaction: a failure leaves the old database as it was.
        self.db.executescript("""
            BEGIN IMMEDIATE;
            DROP VIEW IF EXISTS active_placements;
            DROP INDEX IF EXISTS ordering;
            ALTER TABLE placements RENAME TO shared_placements;
            """ + SCHEMA.replace("PRAGMA user_version=2;", "") + """
            INSERT INTO placements SELECT kind,'all',item,tier,pos FROM shared_placements;
            INSERT INTO placements SELECT p.kind,v.id,p.item,p.tier,p.pos
              FROM shared_placements p JOIN views v ON v.kind=p.kind;
            INSERT INTO unpruned SELECT id,kind FROM views;
            DROP TABLE shared_placements;
            PRAGMA user_version=2;
            COMMIT;
        """)

    def query(self, sql, *params):
        return self.db.execute(sql, params)

    def one(self, sql, *params):
        return self.query(sql, *params).fetchone()

    def library(self, a, kind):
        op = a["op"]
        ident = a.get("id")
        if op == "moveItems":
            # The entire selection is moved in the transaction opened by request().
            target = self.folder(a, kind)
            folders, views = a.get("folders", []), a.get("views", [])
            need(isinstance(folders, list) and isinstance(views, list) and (folders or views), "Empty selection.")
            parents = dict(self.query("SELECT id,parent FROM folders WHERE kind=?", kind))
            moving = set(folders)
            need(moving.issubset(parents), "Unknown folder.")
            ancestor = target
            while ancestor:
                need(ancestor not in moving, "Cannot move a folder inside itself.")
                ancestor = parents[ancestor]
            for entry in moving:
                self.query("UPDATE folders SET parent=? WHERE id=?", target, entry)
            for entry in views:
                changed = self.query("UPDATE views SET folder=? WHERE kind=? AND id=?", target, kind, entry)
                need(changed.rowcount, "Unknown tier list.")
        elif op != "library":
            folder = op.endswith("Folder")
            table = "folders" if folder else "views"
            if ident or op not in ("saveView", "saveFolder"):
                need(self.one(f"SELECT 1 FROM {table} WHERE kind=? AND id=?", kind, ident),
                     "This entry no longer exists. Reload the sidebar.")
            if op == "renameView":
                self.query("UPDATE views SET name=? WHERE kind=? AND id=?", name(a["name"]), kind, ident)
            elif op == "moveView":
                self.query("UPDATE views SET folder=? WHERE kind=? AND id=?", self.folder(a, kind), kind, ident)
            elif op.startswith("delete"):
                if folder:
                    parent = self.one("SELECT parent FROM folders WHERE id=?", ident)[0]
                    self.query("UPDATE views SET folder=? WHERE folder=?", parent, ident)
                    self.query("UPDATE folders SET parent=? WHERE parent=?", parent, ident)
                else:
                    self.query("DELETE FROM sessions WHERE view=?", ident)
                    self.query("DELETE FROM candidate_orders WHERE view=?", ident)
                    self.query("DELETE FROM skip_history WHERE view=?", ident)
                    self.query("DELETE FROM placements WHERE view=?", ident)
                    self.query("DELETE FROM unpruned WHERE view=?", ident)
                    self.query("DELETE FROM list_ranks WHERE kind=? AND view=?", kind, ident)
                self.query(f"DELETE FROM {table} WHERE id=?", ident)
            elif folder:
                if ident:
                    self.query("UPDATE folders SET name=? WHERE id=?", name(a["name"]), ident)
                else:
                    ident = uuid.uuid4().hex
                    self.query("INSERT INTO folders(id,kind,name,parent) VALUES(?,?,?,?)",
                               ident, kind, name(a["name"]), self.folder(a, kind))
            else:
                target = self.folder(a, kind)
                filters = a["filters"]
                need(isinstance(filters, dict) and len(encode(filters)) <= 200000, "Invalid filters.")
                ident = ident or uuid.uuid4().hex
                self.query("INSERT OR REPLACE INTO views VALUES(?,?,?,?,?)",
                           ident, kind, name(a["name"]), encode(filters), target)
                source = a.get("fromView")
                origin = self.list_id(kind, source, a) if source and not a.get("id") else "all"
                if origin != "all":
                    # "Save as" starts from the ranking on screen.
                    self.query("INSERT INTO placements SELECT kind,?,item,tier,pos FROM placements "
                               "WHERE kind=? AND view=?", ident, kind, origin)
                    self.query("INSERT INTO unpruned VALUES(?,?)", ident, kind)
                if source and source != ident:
                    if not a.get("id"):
                        self.query("INSERT INTO candidate_orders SELECT kind,?,ordering FROM candidate_orders "
                                   "WHERE kind=? AND view=?", ident, kind, source)
                    old = self.one("SELECT * FROM sessions WHERE kind=? AND view=?", kind, source)
                    if (old and old["signature"] == a.get("signature")
                            and self.order(kind, source) == self.order(kind, ident)):
                        current = self.one("SELECT generation FROM sessions WHERE kind=? AND view=?", kind, ident)
                        self.query("INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?,?,?)", kind, ident,
                                   old["signature"], (current[0] if current else 0)+1,
                                   old["hand"], old["bag"], old["deferred"])
                        self.query("DELETE FROM skip_history WHERE kind=? AND view=?", kind, ident)
                        self.query("INSERT INTO skip_history SELECT kind,?,steps FROM skip_history "
                                   "WHERE kind=? AND view=?", ident, kind, source)
        return dict(id=ident, views=self.saved_views(),
                    orders=dict(self.query("SELECT view,ordering FROM candidate_orders WHERE kind=?", kind)),
                    folders=[dict(r) for r in self.query("SELECT * FROM folders ORDER BY name COLLATE NOCASE")])

    def saved_views(self, kind=None):
        views = [dict(r) for r in self.query(
            "SELECT * FROM views WHERE ? IS NULL OR kind=? ORDER BY name COLLATE NOCASE", kind, kind)]
        for row in views:
            row["filters"] = json.loads(row["filters"])
        return views

    def order(self, kind, view):
        stored = self.one("SELECT ordering FROM candidate_orders WHERE kind=? AND view=?", kind, view)
        return stored[0] if stored else ""

    def skip_steps(self, kind, view, deferred):
        # A slot restores one skipped card in place. A null slot restores a whole hand.
        # Older sessions only have the flat deferred list, so recover those in batches.
        if not deferred:
            return []
        stored = self.one("SELECT steps FROM skip_history WHERE kind=? AND view=?", kind, view)
        valid = set(deferred)
        steps = []
        for slot, ids in (json.loads(stored[0]) if stored else []):
            remaining = [k for k in ids if k in valid]
            if remaining:
                steps.append([slot, remaining])
        if [k for _, group in steps for k in group] != deferred:
            return [[None, deferred[i:i+BATCH]] for i in range(0, len(deferred), BATCH)]
        return steps

    def folder(self, a, kind):
        target = a.get("folder") or None
        if target:
            need(self.one("SELECT 1 FROM folders WHERE id=? AND kind=?", target, kind), "Unknown folder.")
        return target

    def list_id(self, kind, view, a):
        """The list whose placements a board shows. A draft edits its source list.
        "all" is no list: it is calculated from them."""
        key = a.get("list") or "all" if view == "draft" else view
        need(key in ("all", REST) or self.one("SELECT 1 FROM views WHERE kind=? AND id=?", kind, key),
             "Tier list was removed.")
        return key

    def ordered(self, kind, view, tier, *, include_inactive=False):
        table = "placements" if include_inactive else "active_placements"
        return [r[0] for r in self.query(
            f"SELECT item FROM {table} WHERE kind=? AND view=? AND tier=? ORDER BY pos", kind, view, tier)]

    def layout(self, kind, view, tiers):
        return dict(tiers=tiers, rows={t["id"]: self.ordered(kind, view, t["id"]) for t in tiers})

    def tiers(self, kind):
        rev, tiers = self.one("SELECT rev,tiers FROM boards WHERE kind=?", kind)
        return rev, json.loads(tiers)

    def rankings(self, kind):
        """Every list that counts, each as its items from best to worst."""
        order = {tier["id"]: i for i, tier in enumerate(self.tiers(kind)[1])}
        lists = {}
        for view, key, tier, pos in self.query(
                "SELECT view,item,tier,pos FROM active_placements WHERE kind=? "
                "AND view NOT IN (SELECT view FROM unpruned)", kind):
            if tier in order:
                lists.setdefault(view, []).append((order[tier], pos, key, tier))
        for rows in lists.values():
            rows.sort()
        return lists

    def scores(self, kind, lists=None):
        """rating100 per item."""
        return {key: rating(value) for key, value in self.values(kind, lists).items()}

    def values(self, kind, lists=None):
        """Each item's unrounded rating100: its place in its tier picks the point
        in that tier's band, averaged over the lists that hold it.

        Until the lists themselves are ranked, a list counts by its size. After
        that it counts by its strength, which also limits how far from the middle
        it can take an item."""
        tiers = self.tiers(kind)[1]
        strengths = self.strengths(kind)
        middle = (tiers[-1]["low"] + 100) / 2
        totals = {}
        for view, rows in (self.rankings(kind) if lists is None else lists).items():
            held = Counter(row[0] for row in rows)
            place = Counter()
            strength = strengths and strengths.get(view, UNPLACED) / 100
            for level, _, key, _ in rows:
                within = (held[level] - place[level] - 0.5) / held[level]
                place[level] += 1
                low, high = tiers[level]["low"], tiers[level - 1]["low"] if level else 100
                score = low + within * (high - low)
                weight = len(rows)
                if strengths:
                    weight, score = strength, middle + strength * (score - middle)
                total = totals.setdefault(key, [0, 0])
                total[0] += weight * score
                total[1] += weight
        return {key: points / weight for key, (points, weight) in totals.items()}

    def list_tiers(self, kind):
        stored = self.one("SELECT tiers FROM list_boards WHERE kind=?", kind)
        return json.loads(stored[0]) if stored else LIST_DEFAULTS

    def list_rows(self, kind, tiers):
        rows = {tier["id"]: [] for tier in tiers}
        for view, tier in self.query("SELECT view,tier FROM list_ranks WHERE kind=? ORDER BY pos", kind):
            if tier in rows:
                rows[tier].append(view)
        return rows

    def strengths(self, kind):
        """Percent per placed list, or None while no list has been placed. The
        leftmost list of a tier gets the top of its band."""
        tiers = self.list_tiers(kind)
        rows = self.list_rows(kind, tiers)
        result = {}
        for level, tier in enumerate(tiers):
            held = rows[tier["id"]]
            low, high = tier["low"], tiers[level - 1]["low"] if level else 100
            for place, view in enumerate(held):
                result[view] = low + (len(held) - place) / len(held) * (high - low)
        return result or None

    def list_board(self, kind):
        """The ranking of the lists, and the items as it leaves them."""
        rev, item_tiers = self.tiers(kind)
        tiers = self.list_tiers(kind)
        return dict(rev=rev, tiers=tiers, rows=self.list_rows(kind, tiers),
                    strengths=self.strengths(kind) or {}, unplaced=UNPLACED,
                    overall=dict(self.overall(kind, item_tiers), rev=rev))

    def write_list_rows(self, kind, rows):
        self.query("DELETE FROM list_ranks WHERE kind=?", kind)
        self.db.executemany("INSERT INTO list_ranks VALUES(?,?,?,?)",
                            [(kind, view, tier, pos) for tier, views in rows.items()
                             for pos, view in enumerate(views)])

    def change_lists(self, kind, a):
        rev, tiers, history = self.one("SELECT rev,tiers,history FROM boards WHERE kind=?", kind)
        need(rev == a.get("rev"), "This board changed in another tab. Reload before continuing.")
        ranked = self.list_tiers(kind)
        rows = self.list_rows(kind, ranked)
        if a["op"] == "rankList":
            view, target = a["view"], a.get("tier")
            need(view == REST or self.one("SELECT 1 FROM views WHERE kind=? AND id=?", kind, view),
                 "Tier list was removed.")
            need(target is None or target in rows, "Unknown tier.")
            for views in rows.values():
                if view in views:
                    views.remove(view)
            if target is not None:
                views, anchor = rows[target], a.get("anchor")
                need(anchor is None or anchor in views, "That placement has changed. Reload the board.")
                index = views.index(anchor) + bool(a.get("after")) if anchor else len(views)
                views.insert(index, view)
        else:
            ranked = validate_tiers(a["tiers"])
            keep = {tier["id"] for tier in ranked}
            kept = {key: views for key, views in rows.items() if key in keep}
            for key, views in rows.items():
                if key in keep or not views:
                    continue
                dest = a.get("destinations", {}).get(key)
                need(dest in keep, "Select a destination for every populated tier you remove.")
                kept.setdefault(dest, []).extend(views)
            rows = kept
            self.query("INSERT OR REPLACE INTO list_boards VALUES(?,?)", kind, encode(ranked))
        self.write_list_rows(kind, rows)
        self.save_board(kind, rev, json.loads(tiers), json.loads(history))
        return self.list_board(kind)

    def card_tiers(self, kind, ids):
        """Each card's standing by combined score among everything scored."""
        need(isinstance(ids, list) and 1 <= len(ids) <= 500, "Expected 1–500 card IDs.")
        keys = {item(key) for key in ids}
        lists = self.rankings(kind)
        values = self.values(kind, lists)
        scores = {key: rating(value) for key, value in values.items()}
        tiers = self.tiers(kind)[1]
        counts = Counter(row[2] for rows in lists.values() for row in rows if row[2] in keys)
        ordered = sorted(-value for value in scores.values())
        cards = {}
        for key in keys & scores.keys():
            higher = bisect_left(ordered, -scores[key])
            tier = self.band(tiers, values[key])
            cards[key] = dict(score=scores[key], lists=counts[key],
                              band=tier["name"], color=tier["color"],
                              rank=higher + 1, total=len(ordered))
        return dict(ranked=bool(scores), cards=cards)

    def band(self, tiers, value):
        """The tier whose band a rating100 falls in."""
        return next((t for t in tiers if value >= t["low"] - 1e-9), tiers[-1])

    def overall(self, kind, tiers):
        """Every ranked item in the tier its combined score reaches, best first."""
        values = self.values(kind)
        rows = {tier["id"]: [] for tier in tiers}
        for key in sorted(values, key=lambda key: (-values[key], int(key))):
            rows[self.band(tiers, values[key])["id"]].append(key)
        return dict(tiers=tiers, rows=rows, scores={key: rating(value) for key, value in values.items()})

    def rank_context(self, kind, key):
        rev, tiers = self.tiers(kind)
        lists = self.rankings(kind)
        names = {row["id"]: row for row in self.query(
            "SELECT id,name,folder,filters FROM views WHERE kind=? ORDER BY name COLLATE NOCASE", kind)}
        names[REST] = dict(name="Unsorted", folder=None, filters="{}")
        folders = {row["id"]: row for row in self.query("SELECT * FROM folders WHERE kind=?", kind)}
        found = []
        rows = self.overall(kind, tiers)["rows"]
        ordered = [(tier, k) for tier, keys in rows.items() for k in keys]
        for index, (tier, k) in enumerate(ordered):
            if k == key:
                found.append(dict(id="all", tier=tier, rank=index + 1, population=len(ordered)))
                break
        for view, listed in names.items():
            rows = lists.get(view, [])
            for index, row in enumerate(rows):
                if row[2] == key:
                    folder, path = listed["folder"], []
                    while folder in folders:
                        path.insert(0, folders[folder]["name"])
                        folder = folders[folder]["parent"]
                    found.append(dict(id=view, tier=row[3], rank=index + 1, population=len(rows),
                                      name=listed["name"], folder=" / ".join(path)))
                    break
        # The page narrows these to the lists whose filters match the item.
        choices = [dict(id=view, name=listed["name"], filters=json.loads(listed["filters"]))
                   for view, listed in names.items()]
        # Unsorted has no filters: it takes what no other list matches.
        choices[-1]["rest"] = True
        return dict(rev=rev, tiers=tiers, lists=found, choices=choices)

    def inactive(self, kind, view=None):
        # Start with the small inactive index, even on heavily ranked boards.
        return dict(self.query(
            "SELECT i.item,p.tier FROM inactive_placements i LEFT JOIN placements p "
            "ON p.kind=i.kind AND p.item=i.item AND (? IS NULL OR p.view=?) WHERE i.kind=?",
            view, view, kind))

    def placed(self, kind, tiers, view=None):
        """Items holding a slot, on one list or on any of them."""
        placed = {r[0] for r in self.query(
            "SELECT item FROM placements WHERE kind=? AND (? IS NULL OR view=?)", kind, view, view)}
        inactive = self.inactive(kind, view)
        if inactive:
            tier_ids = {tier["id"] for tier in tiers}
            placed.difference_update(key for key, tier in inactive.items() if tier not in tier_ids)
        return placed, inactive

    def snapshot(self, kind, order):
        # Only unfiltered boards can show placements before Stash returns the matches.
        rev, tiers = self.tiers(kind)
        return dict(self.overall(kind, tiers), rev=rev, order=order, hand=[])

    def position(self, kind, view, tier, anchor=None, after=False):
        # Keep inactive slots in the physical order, including during rebalancing.
        if not anchor:
            last = self.one("SELECT max(pos) FROM placements WHERE kind=? AND view=? AND tier=?",
                            kind, view, tier)[0]
            return (last or 0) + GAP
        for attempt in range(2):
            row = self.one("SELECT pos FROM active_placements WHERE kind=? AND view=? AND tier=? AND item=?",
                           kind, view, tier, anchor)
            need(row, "That placement has changed. Reload the board.")
            pos = row[0]
            if after:
                right = self.one("SELECT min(pos) FROM placements WHERE kind=? AND view=? AND tier=? AND pos>?",
                                 kind, view, tier, pos)[0]
                left, right = pos, right if right is not None else pos + GAP * 2
            else:
                left = self.one("SELECT max(pos) FROM placements WHERE kind=? AND view=? AND tier=? AND pos<?",
                                kind, view, tier, pos)[0]
                left, right = left if left is not None else pos - GAP * 2, pos
            if right - left > 1:
                return (left + right) // 2
            # Repeated drops in the very same gap exhausted its integer space.
            keys = self.ordered(kind, view, tier, include_inactive=True)
            self.db.executemany("UPDATE placements SET pos=? WHERE kind=? AND view=? AND item=?",
                                [(i * GAP, kind, view, key) for i, key in enumerate(keys, 1)])
        raise ValueError("Could not allocate a rank.")

    def previous(self, kind, view, key):
        row = self.one("SELECT tier,pos FROM active_placements WHERE kind=? AND view=? AND item=?", kind, view, key)
        if not row:
            return dict(view=view, item=key, tier=None)
        nxt = self.one("SELECT item FROM active_placements WHERE kind=? AND view=? AND tier=? AND pos>? "
                       "ORDER BY pos LIMIT 1", kind, view, row["tier"], row["pos"])
        return dict(view=view, item=key, tier=row["tier"], anchor=nxt[0] if nxt else None, after=False)

    def apply_move(self, kind, view, move, tiers):
        key, tier = move["item"], move["tier"]
        self.query("DELETE FROM inactive_placements WHERE kind=? AND item=?", kind, key)
        self.query("DELETE FROM placements WHERE kind=? AND view=? AND item=?", kind, view, key)
        if tier:
            need(tier in {r["id"] for r in tiers}, "Unknown tier.")
            pos = self.position(kind, view, tier, move.get("anchor"), move.get("after", False))
            self.query("INSERT INTO placements VALUES(?,?,?,?,?)", kind, view, key, tier, pos)

    def save_board(self, kind, rev, tiers, history):
        self.query("UPDATE boards SET rev=?,tiers=?,history=? WHERE kind=?",
                   rev + 1, encode(tiers), encode(history[-60:]), kind)
        return rev + 1

    def set_tier(self, kind, a):
        # A detail page has no candidate session. Every view reconciles its
        # own hand, skips and remaining pool the next time it opens.
        rev, tiers, history = self.one("SELECT rev,tiers,history FROM boards WHERE kind=?", kind)
        need(rev == a.get("rev"), "The board changed. Check the current tier and try again.")
        key, target = item(a["item"]), a["tier"]
        view = self.list_id(kind, a.get("view", "all"), a)
        need(view != "all", "All is calculated from your tier lists. Choose one of them.")
        tiers = json.loads(tiers)
        need(target is None or any(t["id"] == target for t in tiers), "Unknown tier.")
        previous = self.previous(kind, view, key)
        if target == previous["tier"]:
            return dict(rev=rev, tier=target)
        self.apply_move(kind, view, dict(item=key, tier=target), tiers)
        rev = self.save_board(kind, rev, tiers, json.loads(history) + [previous])
        result = dict(rev=rev, tier=target)
        if target is not None:
            result["score"] = self.scores(kind)[key]
        return result

    def configure(self, kind, old, a):
        new = validate_tiers(a["tiers"])
        keep = {t["id"] for t in new}
        lists = [r[0] for r in self.query("SELECT DISTINCT view FROM placements WHERE kind=?", kind)]
        for row in old:
            if row["id"] in keep:
                continue
            for view in lists:
                keys = self.ordered(kind, view, row["id"], include_inactive=True)
                if not keys:
                    continue
                dest = a.get("destinations", {}).get(row["id"])
                if not dest and not any(self.ordered(kind, v, row["id"]) for v in lists):
                    # An empty tier has no destination picker. Keep its unavailable
                    # records dormant unless the original tier also returns.
                    break
                need(dest in keep, "Select a destination for every populated tier you remove.")
                start = self.position(kind, view, dest)
                self.db.executemany("UPDATE placements SET tier=?,pos=? WHERE kind=? AND view=? AND item=?",
                                    [(dest, start+i*GAP, kind, view, k) for i,k in enumerate(keys)])
        return new

    def placement_check(self, rev, placed, inactive, history, eligible):
        missing = {key for key in placed if key not in eligible and key not in inactive}
        # An unplaced item can still have an inverse that puts it back on the board.
        missing.update(step["item"] for step in history if step["item"] not in eligible)
        returning = {key for key in inactive if key in eligible and key in placed}
        if missing or returning:
            return PlacementCheck(rev, missing, returning)

    def reconcile(self, kind, changes, placed, history):
        missing, returning = changes.missing, changes.returning
        # Inverses point at the old right neighbor. Only replay tiers that lost
        # an anchor, so an unrelated Undo still lands in the original gap.
        for view, tier in {(step.get("view", "all"), step["tier"])
                           for step in history if step.get("anchor") in missing}:
            row = self.ordered(kind, view, tier)
            for step in reversed(history):
                if step.get("view", "all") != view:
                    continue
                key = step["item"]
                if key in row:
                    row.remove(key)
                if step["tier"] != tier:
                    continue
                anchor = step.get("anchor")
                index = row.index(anchor) if anchor in row else len(row)
                if anchor in missing:
                    step["anchor"] = next((k for k in row[index:] if k not in missing), None)
                row.insert(index, key)
        history[:] = [step for step in history if step["item"] not in missing]
        # Keep the tier and physical position so the same Stash ID can return.
        self.db.executemany("INSERT INTO inactive_placements VALUES(?,?)",
                            [(kind, key) for key in missing & placed])
        self.db.executemany("DELETE FROM inactive_placements WHERE kind=? AND item=?",
                            [(kind, key) for key in returning])

    def request(self, a, conn=None):
        with self.lock, self.db:
            self.db.execute("BEGIN" if a.get("op") in ("cardTiers", "rankContext", "revision", "scores", "listBoard") else "BEGIN IMMEDIATE")
            result = self.dispatch(a, check=bool(conn))
        if not isinstance(result, PlacementCheck):
            return result

        # Only a mismatch needs Stash. Release both locks for the read and
        # recheck the board revision and session before applying its answer.
        changes = result.verify(conn, a["kind"])
        with self.lock, self.db:
            self.db.execute("BEGIN IMMEDIATE")
            return self.dispatch(a, changes=changes)

    def dispatch(self, a, *, check=False, changes=None):
        kind, op = a["kind"], a["op"]
        need(isinstance(kind, str) and kind in SORTS, "Unknown board.")
        if op == "cardTiers":
            return self.card_tiers(kind, a.get("ids"))
        if op == "listBoard":
            return self.list_board(kind)
        if op in ("rankList", "configureLists"):
            return self.change_lists(kind, a)
        if op == "setTier":
            return self.set_tier(kind, a)
        if op == "rankContext":
            return self.rank_context(kind, item(a["item"]))
        if op == "scores":
            return dict(rev=self.tiers(kind)[0], scores=self.scores(kind),
                        pending=[r[0] for r in self.query(
                            "SELECT v.name FROM unpruned u JOIN views v ON v.id=u.view WHERE u.kind=?", kind)])
        if op == "library" and a.get("snapshot") and a.get("view") == "all":
            lib = self.library(a, kind)
            lib["snapshot"] = self.snapshot(kind, lib["orders"].get("all", ""))
            return lib
        if op in ("library", "saveView", "deleteView", "saveFolder", "deleteFolder", "moveView", "moveItems", "renameView"):
            return self.library(a, kind)
        view = a.get("view", "all")
        if view not in ("all", "draft", REST):
            if op == "open" and a.get("fromRank"):
                # Another tab may have edited the saved search while Stash
                # matched it. Don't reconcile its hand against an obsolete pool.
                saved = self.one("SELECT filters FROM views WHERE kind=? AND id=?", kind, view)
                if not saved or json.loads(saved["filters"]) != json.loads(a["signature"]):
                    return dict(staleView=True)
            else:
                need(self.one("SELECT 1 FROM views WHERE kind=? AND id=?", kind, view), "Tier list was removed.")
        listing = self.list_id(kind, view, a)
        if op == "revision":
            return dict(self.one("SELECT rev FROM boards WHERE kind=?", kind))
        board = self.one("SELECT * FROM boards WHERE kind=?", kind)
        rev, tiers, history = board["rev"], json.loads(board["tiers"]), json.loads(board["history"])
        if listing == "all" and op != "configure":
            need(op == "open", "All is calculated from your tier lists. Rank on one of them.")
            if check and view != "draft" and a["signature"] == "{}":
                anywhere, inactive = self.placed(kind, tiers)
                pending = self.placement_check(rev, anywhere, inactive, history, set(map(item, a["ids"])))
                if pending:
                    return pending
            if changes and changes.rev == rev:
                self.reconcile(kind, changes, self.placed(kind, tiers)[0], history)
                rev = self.save_board(kind, rev, tiers, history)
            return dict(self.overall(kind, tiers), rev=rev, generation=0, hand=[], skipped=0, undo=None,
                        move=None, remaining=0, order="", upcoming=[])
        draw = op in ("open", "next", "sort", "unskip")
        columns = "*" if draw else "generation,hand,deferred"
        session = self.one(f"SELECT {columns} FROM sessions WHERE kind=? AND view=?", kind, view)
        generation = session["generation"] if session else 0
        if op != "open" or a.get("resume"):
            need(session and rev == a.get("rev") and generation == a.get("generation"),
                 "This board changed in another tab. Reload before continuing.")
        hand = json.loads(session["hand"]) if session else []
        deferred = json.loads(session["deferred"]) if session else []
        move = None
        reconciled = False
        if draw:
            order = a.get("order", "")
            need(isinstance(order, str) and (not order or order.removeprefix("-") in SORTS[kind]),
                 "Invalid candidate order.")
            # Applying a filter creates a separate working board. The previous
            # draft may belong to a different saved view with a different sort.
            origin = a.get("orderFrom") if op == "open" and view == "draft" else None
            if origin:
                need(order == self.order(kind, origin), "Source order changed. Reload this tier list.")
            new_order = bool(origin and order != self.order(kind, view))
            if op == "sort" or new_order:
                self.query("INSERT OR REPLACE INTO candidate_orders VALUES(?,?,?)", kind, view, order)
            else:
                need(order == self.order(kind, view), "Candidate order changed. Reload this tier list.")
            signature = a["signature"]
            need(isinstance(signature, str) and len(signature) <= 200000, "Invalid tier list.")
            # Dict order preserves Stash's sort. A shuffled draw only needs a set.
            ids = map(item, a["ids"])
            eligible = dict.fromkeys(ids) if order else set(ids)
            if op == "open" and view == listing and self.one("SELECT 1 FROM unpruned WHERE view=?", view):
                self.db.executemany("DELETE FROM placements WHERE kind=? AND view=? AND item=?",
                                    [(kind, view, r[0]) for r in self.query(
                                        "SELECT item FROM placements WHERE kind=? AND view=?", kind, view).fetchall()
                                     if r[0] not in eligible])
                self.query("DELETE FROM unpruned WHERE view=?", view)
                rev = self.save_board(kind, rev, tiers, history)
                reconciled = True
            # Dormant slots in existing tiers stay out of the candidate tray
            # until Stash confirms a returning ID. Ignore slots in removed tiers.
            if check and op == "open" and view != "draft" and signature == "{}":
                anywhere, inactive = self.placed(kind, tiers)
                pending = self.placement_check(rev, anywhere, inactive, history, eligible)
                if pending:
                    return pending
            if changes and changes.rev == rev:
                self.reconcile(kind, changes, self.placed(kind, tiers)[0], history)
                hand = [key for key in hand if key not in changes.missing]
                rev = self.save_board(kind, rev, tiers, history)
                reconciled = True
            placed = self.placed(kind, tiers, listing)[0]
            if order:
                for key in placed:
                    eligible.pop(key, None)
            else:
                eligible.difference_update(placed)
            restart = new_order or not session or session["signature"] != signature
            if restart:
                hand, deferred = [], []
            else:
                hand = [k for k in hand if k in eligible or (op == "open" and not order and k not in placed)]
                deferred = [k for k in deferred if k in eligible]
            steps = self.skip_steps(kind, view, deferred)
            if op == "sort":
                hand = []
            bag = []
            if not order and not restart and op != "sort":
                bag = [k for k in json.loads(session["bag"]) if k in eligible]
            if op == "unskip" and steps:
                slot, restored = steps.pop()
                deferred = deferred[:-len(restored)]
                if slot is None:
                    bag = hand + bag
                    hand = restored
                else:
                    hand.insert(min(slot, BATCH - 1), restored[0])
                    if len(hand) > BATCH:
                        bag.insert(0, hand.pop())
                if order:
                    active = set(hand)
                    hand = [k for k in eligible if k in active]
            if order:
                waiting = set(hand).union(deferred)
                bag = [k for k in eligible if k not in waiting]
            else:
                fresh = list(eligible.difference(hand, bag, deferred))
                random.shuffle(fresh)
                bag.extend(fresh)
            if op == "next" and hand:
                steps.append([None, hand])
                deferred.extend(hand)
                hand = []
            elif op == "next" and not bag:
                bag = list(eligible) if order else deferred
                deferred, steps = [], []
            if not hand and (restart or op in ("next", "sort") or (bag and session["bag"] == "[]")):
                hand, bag = bag[:BATCH], bag[BATCH:]
            contents = (signature, encode(hand), encode(bag), encode(deferred))
            if op == "sort" or restart or contents != tuple(session[k] for k in ("signature", "hand", "bag", "deferred")):
                generation += 1
                self.query("INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?,?,?)",
                           kind, view, signature, generation, *contents[1:])
        elif op == "skip":
            key = item(a["item"])
            need(key in hand, "Candidate no longer available.")
            steps = self.skip_steps(kind, view, deferred)
            steps.append([hand.index(key), [key]])
            hand.remove(key)
            deferred.append(key)
        elif op in ("move", "undo"):
            if op == "undo":
                steps = [i for i, step in enumerate(history) if step.get("view", "all") == listing]
                need(steps, "Nothing to undo.")
                move = history.pop(steps[-1])
            else:
                key = item(a["item"])
                previous = self.previous(kind, listing, key)
                need(previous["tier"] or key in hand, "This candidate is no longer available.")
                move = dict(item=key, tier=a.get("tier"), anchor=a.get("anchor"), after=bool(a.get("after")))
                need(move["tier"] or previous["tier"], "Already unplaced.")
                history.append(previous)
            self.apply_move(kind, listing, move, tiers)
            key = move["item"]
            hand = [k for k in hand if k != key]
            deferred = [k for k in deferred if k != key]
            if not move["tier"] and (op != "undo" or a.get("visible", True)):
                hand.insert(0, key)
        elif op == "configure":
            tiers = self.configure(kind, tiers, a)
            history = []
        else:
            raise ValueError("Unknown Tier Maker operation.")
        if op in ("move", "undo", "configure"):
            rev = self.save_board(kind, rev, tiers, history)
        if listing == "all":
            return dict(self.overall(kind, tiers), rev=rev, generation=0, hand=[], skipped=0, undo=None,
                        move=None, remaining=0, order="", upcoming=[])
        if op in ("skip", "move", "undo"):
            generation += 1
            self.query("UPDATE sessions SET generation=?,hand=?,deferred=? WHERE kind=? AND view=?",
                       generation, encode(hand), encode(deferred), kind, view)
        result = dict(rev=rev, generation=generation, hand=hand, skipped=len(deferred),
                      undo=next((step for step in reversed(history) if step.get("view", "all") == listing), None),
                      move=move)
        if draw or op == "skip":
            if steps:
                self.query("INSERT INTO skip_history VALUES(?,?,?) ON CONFLICT(kind,view) "
                           "DO UPDATE SET steps=excluded.steps WHERE steps != excluded.steps",
                           kind, view, encode(steps))
            else:
                self.query("DELETE FROM skip_history WHERE kind=? AND view=?", kind, view)
            result["back"] = ("batch" if steps[-1][0] is None else "single") if steps else None
        if draw:
            # Peek without consuming the queue or changing skip history.
            result.update(remaining=len(bag), order=order, upcoming=bag[:BATCH])
        # A resumed snapshot also needs fresh rows when the active order changed.
        if reconciled or op == "configure" or (draw and a.get("include_rows", True)) or (op == "open" and not a.get("resume")):
            result.update(self.layout(kind, listing, tiers))
        return result


_instance = None
_start = threading.Lock()


def run(fragment):
    global _instance
    with _start:
        if _instance is None:
            _instance = Store(ROOT / "data/tier-maker.sqlite3")
    return _instance.request(fragment["args"], fragment.get("server_connection"))


def shutdown():
    if _instance is not None:
        _instance.db.close()
