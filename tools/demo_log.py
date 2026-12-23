"""Write a backup file with made-up workouts, for screenshots and tests. Nothing in it is anyone's real log.

usage: python3 tools/demo_log.py out.json [last day, YYYY-MM-DD]
"""
import datetime as dt
import json
import os
import random
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from workout_logs import db, transfer  # noqa: E402

# (move, mode, implement, brand, options, start weight, weekly gain, plateau, step)
PLANS = [
    [("Chest Press", "Free weight", "Barbell", "", {"angle": "flat"}, 95, 1.0, 165, 5), ("Pectoral Fly", "Machine", "", "Generic machine", {}, 70, .7, 130, 10),
     ("Shoulder Press", "Free weight", "Dumbbell", "", {"position": "seated"}, 50, .5, 90, 5), ("Lateral Raise", "Free weight", "Dumbbell", "", {}, 20, .2, 40, 5),
     ("Triceps Pushdown", "Cable", "", "Generic machine", {"grip": "rope"}, 40, .5, 75, 5)],
    [("Lat Pulldown", "Cable", "", "Generic machine", {"grip": "wide grip"}, 80, .8, 150, 10), ("Seated Row", "Cable", "", "Generic machine", {}, 80, .8, 150, 10),
     ("Rear Delt Fly", "Machine", "", "Generic machine", {}, 50, .5, 100, 10), ("Biceps Curl", "Free weight", "Dumbbell", "", {}, 40, .35, 70, 5),
     ("Hammer Curl", "Free weight", "Dumbbell", "", {}, 40, .4, 80, 5)],
    [("Squat", "Free weight", "Barbell", "", {"style": "back"}, 95, 1.6, 225, 5), ("Romanian Deadlift", "Free weight", "Barbell", "", {}, 95, 1.3, 205, 5),
     ("Leg Press", "Machine", "", "Generic machine", {}, 180, 2.5, 360, 10), ("Leg Curl", "Machine", "", "Generic machine", {"position": "seated"}, 60, .7, 120, 10),
     ("Calf Raise", "Machine", "", "Generic machine", {"position": "standing"}, 90, 1.0, 180, 10)],
]


def build(end):
    rnd = random.Random(7)
    con = sqlite3.connect(":memory:")
    con.row_factory = sqlite3.Row
    db.init(con)
    xid = {(m, mode): i for i, m, mode in con.execute("SELECT x.id, m.name, x.mode FROM exercise x JOIN movement m ON m.id = x.movement_id")}
    start, turn = end - dt.timedelta(days=560), 0
    for n in range(561):
        day = start + dt.timedelta(days=n)
        if day.weekday() not in (0, 2, 4) and not (day.weekday() == 5 and n % 14 < 7) and n != 560:
            continue
        if rnd.random() < .12 and n != 560 or 200 <= n < 218:   # missed days, and one break
            continue
        wid = con.execute("INSERT INTO workout(date, start_time, notes) VALUES (?, '17:30', ?)",
                          (day.isoformat(), rnd.choice(["Felt strong today", "Short on time", "New shoes!"]) if rnd.random() < .06 else "")).lastrowid
        seq = 0

        def entry(move, mode, imp="", brand="", opts=None):
            nonlocal seq
            seq += 1
            return con.execute("INSERT INTO entry(workout_id, seq, exercise_id, implement, brand, options) VALUES (?,?,?,?,?,?)",
                               (wid, seq, xid[move, mode], imp, brand, db.canon_options(opts))).lastrowid
        if turn % 2 == 0 or n == 560:
            secs = 60 * rnd.randint(18, 26)
            eid = entry(rnd.choice(["Elliptical", "Elliptical", "Rowing Machine"]), "Cardio", "", "Generic machine")
            con.execute("INSERT INTO sets(entry_id, seq, time, duration_s, distance_mi, resistance, calories) VALUES (?,0,'17:31',?,?,?,?)",
                        (eid, secs, round(secs / 3600 * (5.2 + n / 560), 2), 8 + n // 160, round(secs / 60 * 10.5)))
        for i, (move, mode, imp, brand, opts, w0, gain, cap, step) in enumerate(PLANS[turn % 3]):
            if i > 2 and rnd.random() < .2:
                continue
            eid = entry(move, mode, imp, brand, opts)
            base = min(cap, w0 + gain * n / 7) * rnd.uniform(.95, 1.02)
            steps = [(.6, 12, 1)] if i == 0 else []
            for k, (f, reps, warm) in enumerate(steps + [(.85, 10, 0), (.93, 8, 0), (1, 6 + rnd.randint(0, 2), 0)]):
                w = float(round(base * f / step) * step)
                con.execute("INSERT INTO sets(entry_id, seq, time, weight_lb, entered_weight, reps, warmup) VALUES (?,?,'17:55',?,?,?,?)", (eid, k, w, w, reps, warm))
        if turn % 4 == 1:
            con.execute("INSERT INTO sets(entry_id, seq, time, duration_s) VALUES (?,0,'18:20',?)", (entry("Plank", "Bodyweight", "Bodyweight"), 45 + n // 10))
        turn += 1
    return transfer.export(con, {"group_goals": {"Chest": 7, "Upper Back": 7, "Shoulders": 7, "Legs": 7, "Abs": 9, "Cardio": 4}, "last_backup": end.isoformat()})


if __name__ == "__main__":
    out = build(dt.date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else dt.date.today())
    with open(sys.argv[1], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)
    print(f"{len(out['workouts'])} made-up workouts -> {sys.argv[1]}")
