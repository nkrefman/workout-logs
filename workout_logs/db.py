"""SQLite storage for Workout Logs.

Layout:
  muscle_group -> movement -> exercise (movement + mode, with the name shown in summaries)
  a workout has entries ("moves"): one exercise + implement or brand/model + options;
  each different combination of those is its own entry, and sets hang off entries.
Weights are stored in lb.
"""
import json
import os
import sqlite3
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("WORKOUT_DB", os.path.join(ROOT, "data", "workouts.sqlite"))
BACKUP_DIR = os.path.join(os.path.dirname(DB_PATH), "backups")

MODES = ["Free weight", "Machine", "Cable", "Bodyweight", "Cardio"]
LOWER_BACK = ["Back Extension", "Deadlift", "Good Morning"]   # everything else from the old "Back" is upper back

SCHEMA = """
CREATE TABLE IF NOT EXISTS muscle_group (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, sort INTEGER);
CREATE TABLE IF NOT EXISTS movement (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL,
  muscle_group_id INTEGER NOT NULL REFERENCES muscle_group(id),
  secondary_groups TEXT NOT NULL DEFAULT '[]',      -- JSON list of group names
  kind TEXT NOT NULL DEFAULT 'strength',            -- strength | timed | cardio
  option_keys TEXT NOT NULL DEFAULT '[]',           -- JSON list of option keys offered when logging
  option_vals TEXT NOT NULL DEFAULT '{}',           -- JSON {option key: choices this move offers}; a key left out offers all
  description TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS exercise (
  id INTEGER PRIMARY KEY, movement_id INTEGER NOT NULL REFERENCES movement(id),
  mode TEXT NOT NULL, display_name TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0,
  UNIQUE(movement_id, mode));
CREATE TABLE IF NOT EXISTS brand (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL,
  resistance INTEGER NOT NULL DEFAULT 0, cardio INTEGER NOT NULL DEFAULT 0,
  models TEXT NOT NULL DEFAULT '[]', sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS implement (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, mode TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS option_vocab (key TEXT PRIMARY KEY, label TEXT NOT NULL, vals TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS workout (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, start_time TEXT, name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'app');
CREATE INDEX IF NOT EXISTS workout_date ON workout(date);
CREATE TABLE IF NOT EXISTS entry (
  id INTEGER PRIMARY KEY, workout_id INTEGER NOT NULL REFERENCES workout(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, exercise_id INTEGER NOT NULL REFERENCES exercise(id),
  implement TEXT NOT NULL DEFAULT '', brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  options TEXT NOT NULL DEFAULT '{}',               -- canonical JSON (sorted keys)
  notes TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS entry_workout ON entry(workout_id);
CREATE INDEX IF NOT EXISTS entry_exercise ON entry(exercise_id);
CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY, entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, time TEXT,
  weight_lb REAL, reps INTEGER, entered_unit TEXT NOT NULL DEFAULT 'lb', entered_weight REAL,
  duration_s INTEGER, distance_mi REAL, resistance REAL, incline REAL, calories REAL,
  avg_hr INTEGER, spm INTEGER, speed_mph REAL,
  warmup INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS sets_entry ON sets(entry_id);
CREATE TABLE IF NOT EXISTS measurement (id INTEGER PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL, value REAL, unit TEXT, notes TEXT NOT NULL DEFAULT '');
"""

STARTER = os.path.join(ROOT, "static", "starter.json")   # what a new log starts with; the phone-only version reads it too


def connect(path=None):
    con = sqlite3.connect(path or DB_PATH, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("PRAGMA journal_mode = WAL")
    return con


def migrate_groups(con):
    """Older logs had Back (now Upper Back + Lower Back) and Core (now Abs)."""
    names = {r[0] for r in con.execute("SELECT name FROM muscle_group")}
    if "Back" in names and "Upper Back" not in names:
        con.execute("UPDATE muscle_group SET name = 'Upper Back' WHERE name = 'Back'")
    if "Core" in names and "Abs" not in names:
        con.execute("UPDATE muscle_group SET name = 'Abs' WHERE name = 'Core'")
    for mid, sec in con.execute("SELECT id, secondary_groups FROM movement").fetchall():
        new = [{"Back": "Upper Back", "Core": "Abs"}.get(g, g) for g in json.loads(sec)]
        if new != json.loads(sec):
            con.execute("UPDATE movement SET secondary_groups = ? WHERE id = ?", (json.dumps(new), mid))


# choices for options that were switched on but never logged, when moves got their own choices
UNLOGGED_CHOICES = {("Hammer Curl", "position"): ["seated", "standing"], ("Shoulder Press", "position"): ["seated", "standing"],
                    ("Hip Thrust", "legs"): ["one"], ("Torso Rotation", "grip"): ["handles", "rope"],
                    ("Upright Row", "grip"): ["close grip", "wide grip", "rope"]}


def migrate_option_vals(con):
    """Older logs offered every choice of an option on every move. Start each move with the choices logged for it."""
    if "option_vals" in [r[1] for r in con.execute("PRAGMA table_info(movement)")]:
        return
    con.execute("ALTER TABLE movement ADD COLUMN option_vals TEXT NOT NULL DEFAULT '{}'")
    used = {}
    for mid, opts in con.execute("SELECT x.movement_id, e.options FROM entry e JOIN exercise x ON x.id = e.exercise_id"):
        for k, v in json.loads(opts).items():
            used.setdefault((mid, k), set()).add(v)
    vocab = {k: json.loads(v) for k, v in con.execute("SELECT key, vals FROM option_vocab")}
    for mid, name, keys in con.execute("SELECT id, name, option_keys FROM movement").fetchall():
        vals = {}
        for k in json.loads(keys):
            pick = used.get((mid, k)) or UNLOGGED_CHOICES.get((name, k))
            if pick:
                vals[k] = [v for v in vocab.get(k, []) if v in pick]
        con.execute("UPDATE movement SET option_vals = ? WHERE id = ?", (json.dumps(vals), mid))


def seed(con):
    """Fill a brand-new log with the starter moves, equipment and options."""
    with open(STARTER, encoding="utf-8") as f:
        d = json.load(f)
    dump = lambda v: json.dumps(v, ensure_ascii=False)
    for i, g in enumerate(d["groups"]):
        con.execute("INSERT INTO muscle_group(name, sort) VALUES (?, ?)", (g, i))
    gid = {name: i for i, name in con.execute("SELECT id, name FROM muscle_group")}
    for m in d["movements"]:
        mid = con.execute("""INSERT INTO movement(name, muscle_group_id, secondary_groups, kind, option_keys, option_vals, description)
                             VALUES (?,?,?,?,?,?,?)""", (m["name"], gid[m["group"]], dump(m["secondary_groups"]), m["kind"],
                                                         dump(list(m["options"])), dump(m["options"]), m["description"])).lastrowid
        for mode, name in m["exercises"].items():
            con.execute("INSERT INTO exercise(movement_id, mode, display_name) VALUES (?,?,?)", (mid, mode, name))
    for i, b in enumerate(d["brands"]):
        con.execute("INSERT INTO brand(name, sort, resistance, cardio, models) VALUES (?,?,?,?,?)", (b["name"], i, b["resistance"], b["cardio"], dump(b["models"])))
    for mode, names in d["implements"].items():
        for i, n in enumerate(names):
            con.execute("INSERT INTO implement(name, mode, sort) VALUES (?,?,?)", (n, mode, i))
    for k, v in d["vocab"].items():
        con.execute("INSERT INTO option_vocab(key, label, vals) VALUES (?,?,?)", (k, v["label"], dump(v["vals"])))


def init(con):
    con.executescript(SCHEMA)
    if not con.execute("SELECT 1 FROM muscle_group").fetchone():
        seed(con)
        con.commit()
        return
    migrate_groups(con)
    migrate_option_vals(con)
    names = {r[0] for r in con.execute("SELECT name FROM muscle_group")}
    if "Lower Back" not in names:
        con.execute("INSERT INTO muscle_group(name, sort) VALUES ('Lower Back', 2)")
    # lower-back moves that still sit under Upper Back after the split
    con.execute(f"""UPDATE movement SET muscle_group_id = (SELECT id FROM muscle_group WHERE name = 'Lower Back')
                    WHERE name IN ({','.join('?' * len(LOWER_BACK))})
                      AND muscle_group_id = (SELECT id FROM muscle_group WHERE name = 'Upper Back')""", LOWER_BACK)
    con.commit()


def canon_options(opts):
    """Options as canonical JSON: sorted keys, empty values dropped."""
    if isinstance(opts, str):
        opts = json.loads(opts or "{}")
    return json.dumps({k: v for k, v in sorted((opts or {}).items()) if v not in (None, "")}, ensure_ascii=False)


def backup(keep=30):
    """Dated copy of the database, keeping the newest `keep`."""
    if not os.path.exists(DB_PATH):
        return None
    os.makedirs(BACKUP_DIR, exist_ok=True)
    src = connect()
    dest = os.path.join(BACKUP_DIR, time.strftime("workouts-%Y%m%d-%H%M%S.sqlite"))
    with sqlite3.connect(dest) as d:
        src.backup(d)
    src.close()
    files = sorted(f for f in os.listdir(BACKUP_DIR) if f.startswith("workouts-"))
    for f in files[:-keep]:
        os.remove(os.path.join(BACKUP_DIR, f))
    return dest
