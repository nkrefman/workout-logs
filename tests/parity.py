"""The phone-only engine (static/local-core.js) must answer exactly like the Python server.

Sends the same requests to both, starting from the same log, and compares every answer. Needs Node.
usage: python3 tests/parity.py [backup.json]     (default: made-up workouts)
"""
import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
from urllib.parse import urlencode

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = tempfile.mkdtemp()
os.environ["WORKOUT_DB"] = os.path.join(TMP, "w.sqlite")
sys.path[:0] = [os.path.dirname(HERE), os.path.join(os.path.dirname(HERE), "tools")]
arg, sys.argv = sys.argv[1:], sys.argv[:1]
import demo_log  # noqa: E402
import server  # noqa: E402
from workout_logs import db, transfer  # noqa: E402

server.CON = db.connect()
db.init(server.CON)
fresh = transfer.export(server.CON, server.load_settings())
log = json.load(open(arg[0], encoding="utf-8")) if arg else demo_log.build(dt.date.today())
transfer.replace(server.CON, log)
server.CON.commit()
start = transfer.export(server.CON, server.load_settings())
steps = []


def ask(method, path, body=None, **q):
    url = path + ("?" + urlencode(q) if q else "")
    s = {"method": method, "url": url, "body": body}
    try:
        if method == "GET":
            if path.startswith("/api/workout/"):
                out = server.workout(int(path.rsplit("/", 1)[1]))
            else:
                qs = {k: str(v) for k, v in q.items()}
                out = {"/api/meta": server.meta, "/api/due": server.due, "/api/recent-counts": server.recent_counts, "/api/settings": server.load_settings,
                       "/api/workouts": lambda: server.workouts(qs.get("before"), int(qs.get("limit", 30)), qs.get("after")),
                       "/api/last": lambda: server.last_time(qs), "/api/history": lambda: server.history(qs), "/api/combos": lambda: server.combos(qs),
                       "/api/group-history": lambda: server.group_history(qs), "/api/move-history": lambda: server.move_history(qs),
                       "/api/export": lambda: transfer.export(server.CON, server.load_settings())}[path]()
        else:
            out = server.delete(path) if method == "DELETE" else (server.post if method == "POST" else server.put)(path, body)
        server.CON.commit()
        s["expect"] = json.loads(json.dumps(out))
    except (KeyError, ValueError, TypeError) as e:
        server.CON.rollback()
        s["error"] = str(e)
    steps.append(s)
    return s.get("expect")


def read_all(every=1):
    m = ask("GET", "/api/meta")
    for p in ("/api/due", "/api/recent-counts", "/api/settings", "/api/export"):
        ask("GET", p)
    ws = ask("GET", "/api/workouts", limit=5000)
    if ws:
        ask("GET", "/api/workouts", limit=40, before=ws[len(ws) // 2]["date"], after=ws[-1]["date"])
    for w in ws[::every]:
        ask("GET", f"/api/workout/{w['id']}")
    for g in m["groups"]:
        ask("GET", "/api/group-history", group_id=g["id"])
    for mv in m["movements"]:
        if mv["times"]:
            for p in ("/api/history", "/api/combos", "/api/move-history"):
                ask("GET", p, movement_id=mv["id"])
            for c in server.combos({"movement_id": mv["id"]}):
                ask("GET", "/api/last", exercise_id=c["exercise_id"], implement=c["implement"], brand=c["brand"], model=c["model"],
                    options=json.dumps(c["options"]), before_workout=ws[len(ws) // 3]["id"])


read_all()
# writes
m = server.meta()
x = next(e for e in m["exercises"] if e["display_name"] == "Bench Press")
card = next(e for e in m["exercises"] if e["display_name"] == "Elliptical")
move = next(q for q in m["movements"] if q["name"] == "Chest Press")
w = ask("POST", "/api/workout", {"date": dt.date.today().isoformat(), "start_time": "07:00"})
e = ask("POST", "/api/entry", {"workout_id": w["id"], "exercise_id": x["id"], "implement": "Barbell", "options": {"grip": "close grip", "angle": "flat", "x": ""}})
ask("POST", "/api/entry", {"workout_id": w["id"], "exercise_id": x["id"], "implement": "Barbell", "options": {"angle": "flat", "grip": "close grip"}})
c = ask("POST", "/api/entry", {"workout_id": w["id"], "exercise_id": card["id"], "brand": "Generic machine"})
ids = []
for b in ({"entered_weight": 60, "entered_unit": "kg", "reps": "8", "warmup": True}, {"entered_weight": "999.5", "reps": 3}, {"entered_weight": 135, "reps": 12, "warmup": 1},
          {"entered_weight": None, "reps": 9.7, "notes": None}, {"entered_weight": "heavy", "reps": 1}):
    r = ask("POST", "/api/set", {"entry_id": e["id"], "time": "07:05", **b})
    ids += [r["id"]] if r else []
ask("POST", "/api/set", {"entry_id": c["id"], "time": "07:30", "duration_s": 1830, "distance_mi": 9.75, "resistance": 9, "calories": 301})
for i, b in ((0, {"warmup": False}), (1, {"warmup": True}), (1, {"warmup": True, "reps": 4}), (0, {"warmup": 0}), (0, {"entered_weight": 42.5, "entered_unit": "kg"})):
    ask("PUT", f"/api/set/{ids[i]}", b)
ask("PUT", f"/api/workout/{w['id']}", {"notes": "naïve “notes” & <b>tags</b>"})
ask("PUT", f"/api/workout/{w['id']}", {"date": ""})
ask("PUT", f"/api/entry/{e['id']}", {"notes": "x"})
ask("PUT", "/api/settings", {"chart_fit": False, "nonsense": 1, "group_goals": {"Chest": 3, "Legs": 0}})
ask("POST", "/api/brand", {"name": " Acme ", "resistance": 1, "models": ["One", "Two", ""]})
ask("POST", "/api/brand", {"name": "Acme", "cardio": 1, "models": ["Two"]})
ask("POST", "/api/implement", {"name": "Log", "mode": "Free weight"})
ask("POST", "/api/vocab", {"key": "Tempo", "vals": ["slow"]})
ask("POST", "/api/vocab", {"key": "angle", "label": "Angle", "vals": ["incline"]})
ask("POST", "/api/movement-choice", {"movement_id": move["id"], "key": "angle", "val": "steep"})
nm = ask("POST", "/api/movement", {"name": "Log Press", "muscle_group": "Shoulders", "option_keys": ["tempo"], "option_vals": {"tempo": ["slow"]}, "exercises": {"Free weight": "Log Press", "Machine": "Log Machine"}})
ask("POST", "/api/movement", {"id": move["id"], "option_keys": ["grip"], "option_vals": {"grip": ["close grip"]}, "hidden": 1, "exercises": {"Free weight": "Bench"}})
read_all(25)
for p in (f"/api/movement/{move['id']}", f"/api/movement/{nm['id']}", "/api/option/angle", "/api/option/tempo",
          f"/api/brand/{next(b['id'] for b in m['brands'] if b['name'] == 'Generic machine')}", f"/api/set/{ids[-1]}"):
    ask("DELETE", p)
gone = ask("DELETE", f"/api/workout/{w['id']}")
read_all(25)
ask("POST", "/api/restore", {"trash_id": gone["trash_id"]})
ask("DELETE", f"/api/entry/{c['id']}")
read_all(25)

path = os.path.join(TMP, "steps.json")
with open(path, "w", encoding="utf-8") as f:
    json.dump({"fresh": fresh, "start": start, "steps": steps}, f)
sys.exit(subprocess.run(["node", os.path.join(HERE, "parity.js"), path]).returncode)
