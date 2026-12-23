"""Workout Logs server.

Serves the app on 127.0.0.1 and on this computer's private-network address, if it has one (Tailscale or NordVPN Meshnet).
Only this computer and devices on that network get an answer.
usage: python3 -I server.py [port]      (default 8201)
Backs up data/workouts.sqlite on start (data/backups, newest 30 kept).
"""
import datetime
import ipaddress
import json
import os
import re
import sqlite3
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from workout_logs import db  # noqa: E402
from workout_logs import badges  # noqa: E402
from workout_logs import transfer  # noqa: E402

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8201
MESH = ipaddress.ip_network("100.64.0.0/10")
VPN = re.compile(r"utun|tun|tailscale|nordlynx|wg")   # interface names of private networks
STATIC = os.path.join(db.ROOT, "static")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
         ".json": "application/json", ".webmanifest": "application/manifest+json"}
LOCK = threading.Lock()
CON = None

SET_FIELDS = ["weight_lb", "reps", "entered_unit", "entered_weight", "duration_s", "distance_mi", "resistance",
              "incline", "calories", "avg_hr", "spm", "speed_mph", "warmup", "notes", "time"]
KG = 2.2046226218


SETTINGS_PATH = os.path.join(os.path.dirname(db.DB_PATH), "settings.json")
DEFAULT_SETTINGS = {"chart_gap_days": 92,   # dots further apart than this are not joined on charts
                    "chart_range": "all",  # "3m" | "1y" | "3y" | "all" | {"from": "YYYY-MM", "to": "YYYY-MM"}
                    "chart_fit": True,     # date axis: True = zoom to the logged days, False = span the whole chosen range
                    "chart_zero": False,   # vertical axis: True = start at zero, False = zoom to the values
                    "last_backup": "",     # date the user last saved a backup file; the app reminds monthly
                    "backup_later": "",    # don't remind before this date ("Later" was tapped)
                    "group_goals": {}}     # muscle group name -> train it every N days (0 = no goal); unset groups use how often lately


def load_settings():
    try:
        with open(SETTINGS_PATH) as f:
            return {**DEFAULT_SETTINGS, **json.load(f)}
    except (FileNotFoundError, json.JSONDecodeError):
        return dict(DEFAULT_SETTINGS)


def save_settings(changes):
    s = load_settings()
    s.update({k: v for k, v in changes.items() if k in DEFAULT_SETTINGS})
    tmp = SETTINGS_PATH + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f, indent=2)
    os.replace(tmp, SETTINGS_PATH)
    return s


def rows(sql, args=()):
    return [dict(r) for r in CON.execute(sql, args)]


def one(sql, args=()):
    r = CON.execute(sql, args).fetchone()
    return dict(r) if r else None


# ---------------------------------------------------------------- reads
def used_models(brand):
    return [r["model"] for r in rows("SELECT DISTINCT model FROM entry WHERE brand = ? AND model != ''", (brand,))]


def used_choices():
    """{option key: choices found in any workout}"""
    out = {}
    for r in rows("SELECT DISTINCT options FROM entry WHERE options != '{}'"):
        for k, v in json.loads(r["options"]).items():
            out.setdefault(k, set()).add(v)
    return out


def meta():
    movements = rows("SELECT m.*, g.name AS muscle_group FROM movement m JOIN muscle_group g ON g.id = m.muscle_group_id")
    use = {r["exercise_id"]: r for r in rows("""SELECT e.exercise_id, count(DISTINCT e.id) AS n, max(w.date) AS last
                                                FROM entry e JOIN workout w ON w.id = e.workout_id GROUP BY 1""")}
    exercises = rows("SELECT * FROM exercise")
    for x in exercises:
        u = use.get(x["id"], {})
        x["times"], x["last"] = u.get("n", 0), u.get("last")
    for m in movements:
        m["secondary_groups"] = json.loads(m["secondary_groups"])
        m["option_keys"] = json.loads(m["option_keys"])
        m["option_vals"] = json.loads(m["option_vals"])
        xs = [x for x in exercises if x["movement_id"] == m["id"]]
        m["times"] = sum(x["times"] for x in xs)
        m["last"] = max((x["last"] for x in xs if x["last"]), default=None)
    brands = rows("SELECT * FROM brand ORDER BY sort, name")
    used = {r["brand"]: r["n"] for r in rows("SELECT brand, count(*) AS n FROM entry GROUP BY brand")}
    for b in brands:
        b["models"] = json.loads(b["models"])
        b["times"] = used.get(b["name"], 0)
        b["used_models"] = used_models(b["name"])
    logged = used_choices()
    vocab = {r["key"]: {"label": r["label"], "vals": json.loads(r["vals"]), "used": sorted(logged.get(r["key"], ()))} for r in rows("SELECT * FROM option_vocab")}
    return {"groups": rows("SELECT * FROM muscle_group ORDER BY sort"), "movements": movements, "exercises": exercises,
            "brands": brands, "implements": rows("SELECT * FROM implement ORDER BY mode, sort, name"), "vocab": vocab,
            "modes": db.MODES}


def entry_rows(where, args):
    es = rows(f"""SELECT e.*, w.date, x.display_name, x.mode, x.movement_id, m.name AS movement, m.kind
                  FROM entry e JOIN workout w ON w.id = e.workout_id JOIN exercise x ON x.id = e.exercise_id
                  JOIN movement m ON m.id = x.movement_id WHERE {where}""", args)
    if es:
        ids = [e["id"] for e in es]
        sets = rows(f"SELECT * FROM sets WHERE entry_id IN ({','.join('?' * len(ids))}) ORDER BY seq, id", ids)
        by = {}
        for s in sets:
            by.setdefault(s["entry_id"], []).append(s)
        for e in es:
            e["options"] = json.loads(e["options"])
            e["sets"] = by.get(e["id"], [])
    return es


def group_names(workout_ids):
    """Main muscle groups per workout, in the order they were first worked (move order in the workout)."""
    if not workout_ids:
        return {}
    out = {}
    for r in rows(f"""SELECT e.workout_id, g.name, min(e.seq) AS first FROM entry e JOIN exercise x ON x.id = e.exercise_id
                      JOIN movement m ON m.id = x.movement_id JOIN muscle_group g ON g.id = m.muscle_group_id
                      WHERE e.workout_id IN ({','.join('?' * len(workout_ids))})
                      GROUP BY e.workout_id, g.id ORDER BY e.workout_id, first, g.sort""", list(workout_ids)):
        out.setdefault(r["workout_id"], []).append(r["name"])
    return out


def workout(wid):
    w = one("SELECT * FROM workout WHERE id = ?", (wid,))
    if w:
        w["entries"] = entry_rows("e.workout_id = ? ORDER BY e.seq, e.id", (wid,))
        w["groups"] = group_names([wid]).get(wid, [])
        w["title"] = " + ".join(w["groups"])
        b = badges.get(CON)
        w["badges"] = b["workouts"].get(wid, [])
        for e in w["entries"]:
            e["badges"] = b["entries"].get(e["id"], [])
            for st in e["sets"]:
                st["badges"] = b["sets"].get(st["id"], [])
    return w


def workouts(before=None, limit=30, after=None):
    """Newest first. before: dates < before; after: dates >= after (both optional, YYYY-MM-DD)."""
    cond = [c for c, v in (("w.date < ?", before), ("w.date >= ?", after)) if v]
    ws = rows(f"""SELECT w.*, (SELECT count(*) FROM entry e WHERE e.workout_id = w.id) AS moves,
                  (SELECT count(*) FROM sets s JOIN entry e ON e.id = s.entry_id WHERE e.workout_id = w.id) AS sets
                  FROM workout w {'WHERE ' + ' AND '.join(cond) if cond else ''} ORDER BY w.date DESC, w.id DESC LIMIT ?""",
              tuple(v for v in (before, after) if v) + (limit,))
    if ws:
        ids = [w["id"] for w in ws]
        es = rows(f"""SELECT e.workout_id, x.display_name, m.name AS movement, g.name AS grp FROM entry e
                      JOIN exercise x ON x.id = e.exercise_id JOIN movement m ON m.id = x.movement_id
                      JOIN muscle_group g ON g.id = m.muscle_group_id
                      WHERE e.workout_id IN ({','.join('?' * len(ids))}) ORDER BY e.seq""", ids)
        gn = group_names(ids)
        b = badges.get(CON)
        set_ids, entry_ids = {}, {}
        for wid, eid, sid in CON.execute(f"""SELECT e.workout_id, e.id, s.id FROM entry e LEFT JOIN sets s ON s.entry_id = e.id
                                             WHERE e.workout_id IN ({','.join('?' * len(ids))})""", ids).fetchall():
            entry_ids.setdefault(wid, set()).add(eid)
            if sid:
                set_ids.setdefault(wid, []).append(sid)
        for w in ws:
            mine = [e for e in es if e["workout_id"] == w["id"]]
            w["groups"] = gn.get(w["id"], [])
            w["title"] = " + ".join(w["groups"])
            w["names"] = list(dict.fromkeys(e["display_name"] for e in mine))
            w["badges"] = b["workouts"].get(w["id"], [])
            w["records"] = sum(len(b["sets"].get(sid, [])) for sid in set_ids.get(w["id"], [])) + \
                sum(len(b["entries"].get(eid, [])) for eid in entry_ids.get(w["id"], []))
            w["items"] = [{"name": n, "grp": g} for n, g in dict.fromkeys((e["display_name"], e["grp"]) for e in mine)]
    return ws


def due(q=None):
    """Per muscle group: last day it was the main group of a logged set, how often lately, and the goal (every N days)."""
    goals = load_settings().get("group_goals") or {}
    out = []
    for g in rows("SELECT * FROM muscle_group ORDER BY sort"):
        dates = [r["date"] for r in rows("""SELECT DISTINCT w.date FROM workout w JOIN entry e ON e.workout_id = w.id
                     JOIN exercise x ON x.id = e.exercise_id JOIN movement m ON m.id = x.movement_id
                     WHERE m.muscle_group_id = ? AND EXISTS (SELECT 1 FROM sets s WHERE s.entry_id = e.id AND NOT s.warmup)
                     ORDER BY w.date""", (g["id"],))]
        # how often lately: median days between sessions in the last year, ignoring breaks of a month or more
        recent = [d for d in dates if d >= (datetime.date.today() - datetime.timedelta(days=365)).isoformat()]
        ds = [datetime.date.fromisoformat(d) for d in recent]
        gaps = sorted((b - a).days for a, b in zip(ds, ds[1:]) if (b - a).days < 30)
        typical = gaps[len(gaps) // 2] if len(gaps) >= 3 else None
        goal = goals.get(g["name"], typical or 0)
        last_moves, last_ids = [], []
        if dates:
            # moves done for this group last time (any group's moves counted as "also" don't belong here)
            last = rows("""SELECT x.display_name, x.movement_id FROM workout w JOIN entry e ON e.workout_id = w.id
                     JOIN exercise x ON x.id = e.exercise_id JOIN movement m ON m.id = x.movement_id
                     WHERE m.muscle_group_id = ? AND w.date = ? ORDER BY e.seq""", (g["id"], dates[-1]))
            last_moves = list(dict.fromkeys(r["display_name"] for r in last))
            last_ids = list(dict.fromkeys(r["movement_id"] for r in last))
        out.append({"group_id": g["id"], "group": g["name"], "last": dates[-1] if dates else None, "typical": typical,
                    "goal": goal, "goal_set": g["name"] in goals, "last_moves": last_moves,
                    "last_movement_ids": last_ids})
    return out


def recent_counts(q=None):
    """Movement id -> number of days it was done (with a real set) in the last 6 months."""
    since = (datetime.date.today() - datetime.timedelta(days=183)).isoformat()
    return {r["movement_id"]: r["n"] for r in rows("""SELECT x.movement_id, count(DISTINCT w.date) AS n FROM workout w
                 JOIN entry e ON e.workout_id = w.id JOIN exercise x ON x.id = e.exercise_id
                 WHERE w.date >= ? AND EXISTS (SELECT 1 FROM sets s WHERE s.entry_id = e.id AND NOT s.warmup)
                 GROUP BY 1""", (since,))}


def last_time(q):
    """Most recent earlier entry with the same exercise + equipment + options, and the most recent with any equipment."""
    xid = int(q["exercise_id"])
    before = q.get("before_workout") or 0
    # only sessions on or before this workout's date, so editing an old workout compares with what came before it
    w = one("SELECT date FROM workout WHERE id = ?", (before,)) if before else None
    upto = w["date"] if w else "9999-12-31"
    same = entry_rows("""e.exercise_id = ? AND e.implement = ? AND e.brand = ? AND e.model = ? AND e.options = ?
                         AND e.workout_id != ? AND w.date <= ? ORDER BY w.date DESC, e.id DESC LIMIT 3""",
                      (xid, q.get("implement", ""), q.get("brand", ""), q.get("model", ""),
                       db.canon_options(q.get("options") or "{}"), before, upto))
    any_ = entry_rows("e.exercise_id = ? AND e.workout_id != ? AND w.date <= ? ORDER BY w.date DESC, e.id DESC LIMIT 1",
                      (xid, before, upto))
    # recent: the last 3 sessions with this exact setup (newest first), for set-by-set prefill and comparison
    return {"same": same[0] if same else None, "recent": same, "any": any_[0] if any_ else None}


def move_history(q):
    """Every logged entry of a movement, newest first (the page filters to one setup or shows all)."""
    mid = int(q["movement_id"])
    limit = int(q.get("limit", 400))
    return entry_rows("x.movement_id = ? ORDER BY w.date DESC, e.id DESC LIMIT ?", (mid, limit))


def combos(q):
    """Equipment + options combinations used for a movement, most recent first."""
    out = rows("""SELECT e.exercise_id, x.display_name, x.mode, e.implement, e.brand, e.model, e.options,
                         count(*) AS times, max(w.date) AS last
                  FROM entry e JOIN workout w ON w.id = e.workout_id JOIN exercise x ON x.id = e.exercise_id
                  WHERE x.movement_id = ? GROUP BY 1,4,5,6,7 ORDER BY last DESC, times DESC""", (int(q["movement_id"]),))
    for c in out:
        c["options"] = json.loads(c["options"])
    return out


def history(q):
    """Per-day points for every equipment + options combination of one movement."""
    mid = int(q["movement_id"])
    es = entry_rows("x.movement_id = ? ORDER BY w.date, e.id", (mid,))
    series = {}
    for e in es:
        key = json.dumps([e["display_name"], e["implement"], e["brand"], e["model"], e["options"]])
        work = [s for s in e["sets"] if not s["warmup"]] or e["sets"]
        p = {"date": e["date"], "entry_id": e["id"], "workout_id": e["workout_id"], "sets": len(e["sets"])}
        if e["kind"] == "cardio":
            dur = sum(s["duration_s"] or 0 for s in work)
            dist = sum(s["distance_mi"] or 0 for s in work)
            p.update(duration_min=round(dur / 60, 4) if dur else None, distance_mi=round(dist, 2) if dist else None,
                     pace_min_mi=round(dur / 60 / dist, 2) if dur and dist else None,
                     mph=round(dist / (dur / 3600), 2) if dur and dist else None,
                     resistance=max((s["resistance"] for s in work if s["resistance"] is not None), default=None),
                     calories=sum(s["calories"] or 0 for s in work) or None)
        elif e["kind"] == "timed":
            p.update(duration_s=max((s["duration_s"] or 0 for s in work), default=None))
            # each working set in order (warm-ups left out), so the chart can pick or split by set number
            p["by_set"] = [{"duration_s": s["duration_s"]} for s in e["sets"] if not s["warmup"]]
        else:
            ws = [s for s in work if s["reps"]]
            p.update(top_weight=max((s["weight_lb"] or 0 for s in ws), default=None),
                     est_1rm=round(max(((s["weight_lb"] or 0) * (1 + s["reps"] / 30) for s in ws), default=0), 1) or None,
                     volume=round(sum((s["weight_lb"] or 0) * s["reps"] for s in ws)) or None,
                     reps=sum(s["reps"] for s in ws) or None)
            p["by_set"] = [{"w": s["weight_lb"] or 0, "r": s["reps"] or 0} for s in e["sets"] if not s["warmup"]]
        s = series.setdefault(key, {"display_name": e["display_name"], "mode": e["mode"], "implement": e["implement"],
                                    "brand": e["brand"], "model": e["model"], "options": e["options"],
                                    "kind": e["kind"], "points": []})
        if s["points"] and s["points"][-1]["date"] == p["date"]:
            continue   # one point per day per combination
        s["points"].append(p)
    out = sorted(series.values(), key=lambda s: (-len(s["points"]), s["display_name"]))
    return {"movement": one("SELECT * FROM movement WHERE id = ?", (mid,)), "series": out}


def group_history(q):
    """One line for a whole muscle group (main group of each move): per-day totals across all its moves."""
    gid = int(q["group_id"])
    g = one("SELECT * FROM muscle_group WHERE id = ?", (gid,))
    es = entry_rows("m.muscle_group_id = ? ORDER BY w.date, e.id", (gid,))
    days = {}
    for e in es:
        d = days.setdefault(e["date"], {"date": e["date"], "workout_id": e["workout_id"], "moves": set(),
                                         "volume": 0, "reps": 0, "sets": 0, "secs": 0, "dist": 0, "cal": 0})
        d["moves"].add(e["movement"])
        for st in e["sets"]:
            if st["warmup"]:
                continue
            d["sets"] += 1
            d["reps"] += st["reps"] or 0
            d["volume"] += (st["weight_lb"] or 0) * (st["reps"] or 0)
            d["secs"] += st["duration_s"] or 0
            d["dist"] += st["distance_mi"] or 0
            d["cal"] += st["calories"] or 0
    pts = []
    for d in days.values():
        pts.append({"date": d["date"], "workout_id": d["workout_id"], "moves": len(d["moves"]), "sets": d["sets"] or None,
                    "volume": round(d["volume"]) or None, "reps": d["reps"] or None,
                    "duration_min": round(d["secs"] / 60, 4) or None, "distance_mi": round(d["dist"], 2) or None,
                    "calories": round(d["cal"]) or None})
    kind = "group_cardio" if g["name"] == "Cardio" else "group"
    series = [{"display_name": f"All {g['name']} moves", "mode": "", "implement": "", "brand": "", "model": "",
               "options": {}, "kind": kind, "points": pts}] if pts else []
    return {"movement": {"id": None, "name": g["name"], "kind": kind, "muscle_group_id": gid}, "series": series}


# ---------------------------------------------------------------- writes
def check_warmup(entry_id, set_id, warm):
    """Warm-ups only at the start of a move: a set can be a warm-up only if every set before it is one,
    and can stop being one only if no warm-up comes after it. set_id None = a new set added at the end."""
    sets = rows("SELECT id, warmup FROM sets WHERE entry_id = ? ORDER BY seq, id", (entry_id,))
    i = len(sets) if set_id is None else next(k for k, x in enumerate(sets) if x["id"] == set_id)
    if warm and any(not x["warmup"] for x in sets[:i]):
        raise ValueError("only the first sets of a move can be warm-ups")
    if not warm and any(x["warmup"] for x in sets[i + 1:]):
        raise ValueError("a later set is still a warm-up; un-mark that one first")


def clean_set(body):
    s = {k: body.get(k) for k in SET_FIELDS if k in body}
    for k in ("weight_lb", "entered_weight", "distance_mi", "resistance", "incline", "calories", "speed_mph"):
        if k in s and s[k] not in (None, ""):
            s[k] = float(s[k])
        elif k in s:
            s[k] = None
    for k in ("reps", "duration_s", "avg_hr", "spm"):
        if k in s and s[k] not in (None, ""):
            s[k] = int(float(s[k]))
        elif k in s:
            s[k] = None
    if "entered_weight" in s:
        unit = s.get("entered_unit") or "lb"
        s["entered_unit"] = unit
        w = s["entered_weight"]
        s["weight_lb"] = None if w is None else round(w * KG, 1) if unit == "kg" else w
    if "warmup" in s:
        s["warmup"] = 1 if s["warmup"] else 0
    if "notes" in s:
        s["notes"] = s["notes"] or ""
    return s


def post(path, body):
    if path == "/api/workout":
        wid = CON.execute("INSERT INTO workout(date, start_time, name, notes) VALUES (?,?,?,?)",
                          (body.get("date") or time.strftime("%Y-%m-%d"), body.get("start_time") or time.strftime("%H:%M"),
                           body.get("name", ""), body.get("notes", ""))).lastrowid
        return workout(wid)
    if path == "/api/import":   # replace the whole log with a backup file
        transfer.check(body)
        db.backup()   # the log as it was stays in data/backups
        transfer.replace(CON, body)
        save_settings({**(body.get("settings") or {}), "last_backup": time.strftime("%Y-%m-%d"), "backup_later": ""})
        return {"ok": True}
    if path == "/api/restore":
        return restore_workout(body["trash_id"])
    if path == "/api/entry":
        combo = (int(body["workout_id"]), int(body["exercise_id"]), body.get("implement", ""), body.get("brand", ""),
                 body.get("model", ""), db.canon_options(body.get("options") or {}))
        ex = one("""SELECT id FROM entry WHERE workout_id=? AND exercise_id=? AND implement=? AND brand=? AND model=?
                    AND options=?""", combo)
        if ex:
            return {"id": ex["id"], "existing": True}
        seq = CON.execute("SELECT coalesce(max(seq), -1) + 1 FROM entry WHERE workout_id = ?", (combo[0],)).fetchone()[0]
        eid = CON.execute("""INSERT INTO entry(workout_id, exercise_id, implement, brand, model, options, seq)
                             VALUES (?,?,?,?,?,?,?)""", combo + (seq,)).lastrowid
        return {"id": eid, "existing": False}
    if path == "/api/set":
        s = clean_set(body)
        eid = int(body["entry_id"])
        if s.get("warmup"):
            check_warmup(eid, None, True)
        s["entry_id"] = eid
        s["seq"] = CON.execute("SELECT coalesce(max(seq), -1) + 1 FROM sets WHERE entry_id = ?", (eid,)).fetchone()[0]
        s.setdefault("time", time.strftime("%H:%M"))
        cols = list(s)
        sid = CON.execute(f"INSERT INTO sets({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
                          [s[c] for c in cols]).lastrowid
        return one("SELECT * FROM sets WHERE id = ?", (sid,))
    if path == "/api/brand":
        name = body["name"].strip()
        old = one("SELECT models FROM brand WHERE name = ?", (name,))
        lost = set(json.loads(old["models"]) if old else []) - set(body.get("models", []))
        if lost & set(used_models(name)):
            raise ValueError("this model is in a workout, so it can't be deleted")
        CON.execute("INSERT OR IGNORE INTO brand(name, sort) VALUES (?, 50)", (name,))
        CON.execute("UPDATE brand SET resistance=?, cardio=?, models=? WHERE name=?",
                    (1 if body.get("resistance") else 0, 1 if body.get("cardio") else 0,
                     json.dumps([m for m in body.get("models", []) if m]), name))
        return {"ok": True}
    if path == "/api/implement":
        CON.execute("INSERT OR IGNORE INTO implement(name, mode, sort) VALUES (?,?,50)", (body["name"].strip(), body["mode"]))
        return {"ok": True}
    if path == "/api/vocab":
        key = body["key"].strip().lower()
        old = one("SELECT vals FROM option_vocab WHERE key = ?", (key,))
        lost = set(json.loads(old["vals"]) if old else []) - set(body.get("vals", []))
        if lost & used_choices().get(key, set()):
            raise ValueError("this choice is in a workout, so it can't be deleted")
        CON.execute("INSERT INTO option_vocab(key, label, vals) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET label=excluded.label, vals=excluded.vals",
                    (key, body.get("label") or key.capitalize(), json.dumps([v for v in body.get("vals", []) if v])))
        return {"ok": True}
    if path == "/api/movement-choice":   # offer one more choice of an option on this move
        m = one("SELECT id, option_vals FROM movement WHERE id = ?", (int(body["movement_id"]),))
        vals = json.loads(m["option_vals"])
        if body["key"] in vals and body["val"] not in vals[body["key"]]:   # a key left out already offers all
            vals[body["key"]].append(body["val"])
            CON.execute("UPDATE movement SET option_vals = ? WHERE id = ?", (json.dumps(vals), m["id"]))
        return {"ok": True}
    if path == "/api/movement":
        if body.get("id"):
            CON.execute("UPDATE movement SET option_keys=?, option_vals=?, description=?, hidden=?, secondary_groups=? WHERE id=?",
                        (json.dumps(body.get("option_keys", [])), json.dumps(body.get("option_vals", {})), body.get("description", ""), 1 if body.get("hidden") else 0,
                         json.dumps(body.get("secondary_groups", [])), int(body["id"])))
            mid = int(body["id"])
        else:
            gid = one("SELECT id FROM muscle_group WHERE name = ?", (body["muscle_group"],))["id"]
            mid = CON.execute("INSERT INTO movement(name, muscle_group_id, kind, option_keys, option_vals, secondary_groups, description) VALUES (?,?,?,?,?,?,?)",
                              (body["name"].strip(), gid, body.get("kind", "strength"), json.dumps(body.get("option_keys", [])),
                               json.dumps(body.get("option_vals", {})), json.dumps(body.get("secondary_groups", [])),
                               body.get("description", ""))).lastrowid
        for mode, name in (body.get("exercises") or {}).items():
            CON.execute("INSERT INTO exercise(movement_id, mode, display_name) VALUES (?,?,?) ON CONFLICT(movement_id, mode) DO UPDATE SET display_name=excluded.display_name",
                        (mid, mode, name.strip()))
        return {"id": mid}
    raise KeyError(path)


def put(path, body):
    if path == "/api/settings":
        return save_settings(body)
    kind, _, ident = path[len("/api/"):].partition("/")
    ident = int(ident)
    if kind == "set":
        s = clean_set(body)
        cur = one("SELECT entry_id, warmup FROM sets WHERE id = ?", (ident,))
        if "warmup" in s and bool(s["warmup"]) != bool(cur["warmup"]):   # only check changes, so older sets stay editable
            check_warmup(cur["entry_id"], ident, bool(s["warmup"]))
        if s:
            CON.execute(f"UPDATE sets SET {','.join(c + '=?' for c in s)} WHERE id=?", list(s.values()) + [ident])
        return one("SELECT * FROM sets WHERE id = ?", (ident,))
    if kind == "workout":
        if "date" in body:
            datetime.date.fromisoformat(body["date"])   # a cleared date box sends "": refuse it, keep the old date
        for k in ("date", "start_time", "name", "notes"):
            if k in body:
                CON.execute(f"UPDATE workout SET {k}=? WHERE id=?", (body[k], ident))
        return workout(ident)
    if kind == "entry":
        if "notes" in body:
            CON.execute("UPDATE entry SET notes=? WHERE id=?", (body["notes"], ident))
        return {"ok": True}
    raise KeyError(path)


def table_rows(table, where, args):
    return [dict(r) for r in CON.execute(f"SELECT * FROM {table} WHERE {where}", args)]


def trash_workout(wid):
    """Keep a full copy of a workout before deleting it, so it can be put back (POST /api/restore)."""
    ws = table_rows("workout", "id = ?", (wid,))
    if not ws:
        return None
    es = table_rows("entry", "workout_id = ? ORDER BY seq, id", (wid,))
    for e in es:
        e["sets"] = table_rows("sets", "entry_id = ? ORDER BY seq, id", (e["id"],))
    CON.execute("CREATE TABLE IF NOT EXISTS trash(id INTEGER PRIMARY KEY, kind TEXT, deleted_at TEXT, data TEXT)")
    return CON.execute("INSERT INTO trash(kind, deleted_at, data) VALUES ('workout', ?, ?)",
                       (time.strftime("%Y-%m-%d %H:%M:%S"), json.dumps({"workout": ws[0], "entries": es}))).lastrowid


def restore_workout(trash_id):
    t = one("SELECT data FROM trash WHERE id = ? AND kind = 'workout'", (int(trash_id),))
    if not t:
        raise KeyError("nothing to restore")
    d = json.loads(t["data"])

    def put_row(table, row):
        row = {k: v for k, v in row.items() if k != "sets"}
        if one(f"SELECT 1 FROM {table} WHERE id = ?", (row["id"],)):
            row.pop("id")   # the old id was reused since; take a new one
        cols = list(row)
        return CON.execute(f"INSERT INTO {table}({','.join(cols)}) VALUES ({','.join('?' * len(cols))})",
                           [row[c] for c in cols]).lastrowid

    wid = put_row("workout", d["workout"])
    for e in d["entries"]:
        eid = put_row("entry", {**e, "workout_id": wid})
        for s_ in e["sets"]:
            put_row("sets", {**s_, "entry_id": eid})
    CON.execute("DELETE FROM trash WHERE id = ?", (int(trash_id),))
    return workout(wid)


def delete_movement(mid):
    """Only a move that was never logged can go; one with history can be hidden instead."""
    if not one("SELECT 1 FROM movement WHERE id = ?", (mid,)):
        raise ValueError("that move is already gone")
    if one("SELECT 1 FROM entry e JOIN exercise x ON x.id = e.exercise_id WHERE x.movement_id = ?", (mid,)):
        raise ValueError("this move is in a workout, so it can only be hidden")
    CON.execute("DELETE FROM exercise WHERE movement_id = ?", (mid,))
    CON.execute("DELETE FROM movement WHERE id = ?", (mid,))
    return {"ok": True}


def delete_brand(bid):
    """Only a brand that was never logged can go; one with history can be switched off instead."""
    b = one("SELECT name FROM brand WHERE id = ?", (bid,))
    if not b:
        raise ValueError("that brand is already gone")
    if one("SELECT 1 FROM entry WHERE brand = ?", (b["name"],)):
        raise ValueError("this brand is in a workout, so it can only be switched off")
    CON.execute("DELETE FROM brand WHERE id = ?", (bid,))
    return {"ok": True}


def delete_option(key):
    """Only an option that was never logged can go; moves that ask for it stop asking."""
    if used_choices().get(key):
        raise ValueError("this option is in a workout, so it can't be deleted")
    for m in rows("SELECT id, option_keys, option_vals FROM movement"):
        keys, vals = json.loads(m["option_keys"]), json.loads(m["option_vals"])
        if key in keys or key in vals:
            vals.pop(key, None)
            CON.execute("UPDATE movement SET option_keys = ?, option_vals = ? WHERE id = ?",
                        (json.dumps([k for k in keys if k != key]), json.dumps(vals), m["id"]))
    CON.execute("DELETE FROM option_vocab WHERE key = ?", (key,))
    return {"ok": True}


def delete(path):
    kind, _, ident = path[len("/api/"):].partition("/")
    if kind == "movement":
        return delete_movement(int(ident))
    if kind == "brand":
        return delete_brand(int(ident))
    if kind == "option":
        return delete_option(unquote(ident))
    table = {"set": "sets", "entry": "entry", "workout": "workout"}[kind]
    if kind == "workout":
        tid = trash_workout(int(ident))
        CON.execute("DELETE FROM workout WHERE id = ?", (int(ident),))
        return {"ok": True, "trash_id": tid}
    CON.execute(f"DELETE FROM {table} WHERE id = ?", (int(ident),))
    return {"ok": True}


# ---------------------------------------------------------------- http
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def allowed(self):
        ip = ipaddress.ip_address(self.client_address[0])
        return ip.is_loopback or ip in MESH

    def send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def api(self, fn):
        if not self.allowed():
            return self.send(403, {"error": "forbidden"})
        try:
            with LOCK:
                out = fn()
                CON.commit()
            self.send(200, out)
        except (KeyError, ValueError, TypeError, sqlite3.Error) as e:
            CON.rollback()
            self.send(400, {"error": f"{type(e).__name__}: {e}"})

    def do_GET(self):
        if not self.allowed():
            return self.send(403, {"error": "forbidden"})
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = u.path
        if p.startswith("/api/"):
            routes = {"/api/meta": meta, "/api/workouts": lambda: workouts(q.get("before"), int(q.get("limit", 30)), q.get("after")),
                      "/api/first-date": lambda: {"date": one("SELECT min(date) AS d FROM workout")["d"]},
                      "/api/last": lambda: last_time(q), "/api/history": lambda: history(q), "/api/group-history": lambda: group_history(q),
                      "/api/combos": lambda: combos(q), "/api/settings": load_settings,
                      "/api/move-history": lambda: move_history(q), "/api/due": due, "/api/recent-counts": recent_counts,
                      "/api/export": lambda: transfer.export(CON, load_settings())}
            if p.startswith("/api/workout/"):
                return self.api(lambda: workout(int(p.rsplit("/", 1)[1])))
            if p in routes:
                return self.api(routes[p])
            return self.send(404, {"error": "not found"})
        if p == "/mode.js":   # static/mode.js is for the phone-only version; here the pages talk to this server
            return self.send(200, b"window.WL_LOCAL = false;\n", TYPES[".js"])
        f = os.path.normpath(os.path.join(STATIC, (p.lstrip("/") or "index.html")))
        if not f.startswith(STATIC) or not os.path.isfile(f):
            f = os.path.join(STATIC, "index.html")
        with open(f, "rb") as fh:
            self.send(200, fh.read(), TYPES.get(os.path.splitext(f)[1], "application/octet-stream"))

    def do_POST(self):
        b = self.body()
        self.api(lambda: post(urlparse(self.path).path, b))

    def do_PUT(self):
        b = self.body()
        self.api(lambda: put(urlparse(self.path).path, b))

    def do_DELETE(self):
        self.api(lambda: delete(urlparse(self.path).path))


def private_ips():
    """This computer's addresses on a private network such as Tailscale or NordVPN Meshnet (100.64.0.0/10), looking only at
    VPN interfaces: some internet providers hand out addresses in that range too, and those must stay closed."""
    out = []
    for cmd in (["ifconfig"], ["ip", "-4", "addr"]):
        try:
            text = subprocess.run(cmd, capture_output=True, text=True).stdout
        except FileNotFoundError:
            continue
        name = ""
        for line in text.splitlines():
            if (m := re.match(r"(?:\d+: )?([\w.@-]+):", line)):
                name = m[1]
            if (m := re.match(r"\s+inet (?:addr:)?(\d+\.\d+\.\d+\.\d+)", line)) and VPN.match(name) and ipaddress.ip_address(m[1]) in MESH:
                out.append(m[1])
        break
    return list(dict.fromkeys(out))


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], (ConnectionResetError, BrokenPipeError, TimeoutError)):
            return   # the phone dropped the connection (sleep, network change); nothing to report
        super().handle_error(request, client_address)


def serve(ip):
    Server((ip, PORT), Handler).serve_forever()


def main():
    global CON
    os.makedirs(os.path.dirname(db.DB_PATH), exist_ok=True)
    b = db.backup()
    CON = db.connect()
    db.init(CON)
    ips = ["127.0.0.1"] + private_ips()
    for ip in ips:
        threading.Thread(target=serve, args=(ip,), daemon=True).start()
    print("Workout Logs on " + ", ".join(f"http://{ip}:{PORT}/" for ip in ips) + (f"  (backup: {os.path.basename(b)})" if b else ""), flush=True)
    if len(ips) == 1:
        print("No private network found, so only this computer can open it. To use it from your phone, turn on Tailscale or Meshnet and restart.", flush=True)
    threading.Event().wait()


if __name__ == "__main__":
    main()
