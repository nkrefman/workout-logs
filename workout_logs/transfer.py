"""Whole-log backup file: the same JSON for this server and for the phone-only version (static/local-core.js).

{"app": "workout-logs", "format": 1, "exported_at", "settings", "groups", "movements", "exercises", "brands",
 "implements", "vocab", "workouts": [{..., "entries": [{..., "sets": [...]}]}]}
"""
import datetime
import json
import re

FORMAT = 1
JSON_COLS = {"movement": ("secondary_groups", "option_keys", "option_vals"), "brand": ("models",), "option_vocab": ("vals",),
             "entry": ("options",)}
TABLES = {"groups": "muscle_group", "movements": "movement", "exercises": "exercise", "brands": "brand",
          "implements": "implement", "vocab": "option_vocab"}


def _rows(con, table, where="1", args=()):
    out = []
    for r in con.execute(f"SELECT * FROM {table} WHERE {where}", args):
        d = {k: r[k] for k in r.keys() if not k.startswith("gymbook_")}   # columns only an imported log has
        for c in JSON_COLS.get(table, ()):
            d[c] = json.loads(d[c])
        out.append(d)
    return out


def export(con, settings):
    out = {"app": "workout-logs", "format": FORMAT, "exported_at": datetime.datetime.now().isoformat(timespec="seconds"), "settings": settings}
    for key, table in TABLES.items():
        out[key] = _rows(con, table, "1 ORDER BY " + ("key" if table == "option_vocab" else "id"))
    ws = _rows(con, "workout", "1 ORDER BY date, id")
    entries, sets = {}, {}
    for s in _rows(con, "sets", "1 ORDER BY entry_id, seq, id"):
        sets.setdefault(s.pop("entry_id"), []).append(s)
    for e in _rows(con, "entry", "1 ORDER BY workout_id, seq, id"):
        e["sets"] = sets.get(e["id"], [])
        entries.setdefault(e.pop("workout_id"), []).append(e)
    for w in ws:
        w["entries"] = entries.get(w["id"], [])
    out["workouts"] = ws
    return out


def check(d):
    """Refuse anything that isn't a complete backup before touching the log."""
    if not isinstance(d, dict) or d.get("app") != "workout-logs":
        raise ValueError("this isn't a Workout Logs backup")
    if d.get("format") != FORMAT:
        raise ValueError("this backup was made by a newer version of the app")
    for k in [*TABLES, "workouts"]:
        if not isinstance(d.get(k), list):
            raise ValueError(f"the backup is incomplete ({k} is missing)")
    groups = {g["id"] for g in d["groups"]}
    moves = {m["id"] for m in d["movements"] if m["muscle_group_id"] in groups}
    exercises = {x["id"] for x in d["exercises"] if x["movement_id"] in moves}
    if len(moves) != len(d["movements"]) or len(exercises) != len(d["exercises"]):
        raise ValueError("the backup is damaged (a move is missing)")
    for w in d["workouts"]:
        if not re.fullmatch(r"\d{4}-\d\d-\d\d", str(w.get("date"))):
            raise ValueError("the backup is damaged (a workout has no valid date)")
        datetime.date.fromisoformat(w["date"])
        for e in w["entries"]:
            if e["exercise_id"] not in exercises or not isinstance(e["sets"], list):
                raise ValueError(f"the backup is damaged (the workout on {w['date']})")


def replace(con, d):
    """Replace the whole log with a backup. The caller commits, or rolls back if this raises."""
    check(d)
    cols = {t: [r[1] for r in con.execute(f"PRAGMA table_info({t})")] for t in [*TABLES.values(), "workout", "entry", "sets"]}

    def put(table, row):
        row = {k: v for k, v in row.items() if k in cols[table] and not k.startswith("gymbook_")}
        for c in JSON_COLS.get(table, ()):
            # entry options are compared as text, so they need one spelling: sorted keys
            row[c] = json.dumps(row[c], ensure_ascii=False, sort_keys=table == "entry")
        con.execute(f"INSERT INTO {table}({','.join(row)}) VALUES ({','.join('?' * len(row))})", list(row.values()))

    for t in ("sets", "entry", "workout", "exercise", "movement", "muscle_group", "brand", "implement", "option_vocab"):
        con.execute(f"DELETE FROM {t}")
    for key, table in TABLES.items():
        for row in d[key]:
            put(table, row)
    for w in d["workouts"]:
        put("workout", w)
        for e in w["entries"]:
            put("entry", {**e, "workout_id": w["id"]})
            for s in e["sets"]:
                put("sets", {**s, "entry_id": e["id"]})
