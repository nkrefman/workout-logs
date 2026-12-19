"""Accomplishment badges, worked out in one pass over every set in date order.

Records compare a move only with earlier sessions of the same setup (same exercise, equipment and options),
because different machines and options aren't comparable. Warm-up sets never count.

Set badges     heaviest (strength), rep_pr (more reps at a weight than ever at that weight or more),
               hot_set (heaviest ever for that set number, e.g. the heaviest 3rd set; "Hot start" for set 1),
               longest / farthest / fastest (cardio, timed holds)
Move badges    volume_pr (most weight x reps in one session), nth (10th, 25th, 50th, 100th... time doing the move)
Workout badges nth_workout (100th, 200th...), streak (weeks in a row with a workout), comeback (first after 2+ weeks off)

Records have a time frame: "all-time" when nothing earlier with the setup was as good, otherwise the best in
N years, where N is the whole number of years since the last session that was as good (1 year at least).
A record badge carries "yrs": 0 for all-time, else N.
"""
import datetime as dt
import json

MIN_PRIOR = 2          # a record needs at least this many earlier sessions of the setup, so early sessions aren't all "records"
MIN_PRIOR_VOLUME = 3
MOVE_MILESTONES = {10, 25, 50, 100, 150, 200, 250, 300, 400, 500}
STREAKS = {4, 8, 12, 26, 52}
COMEBACK_DAYS = 14
FASTEST_MIN_S = 600    # pace records only for cardio sessions of 10 minutes or more


def badge(kind, label, detail="", yrs=None):
    b = {"k": kind, "label": label, "detail": detail}
    if yrs is not None:
        b["yrs"] = yrs
    return b


def standing(hist, d, v, min_prior=MIN_PRIOR):
    """hist: earlier (date, value) pairs, oldest first. If v beats every value within some window, return
    (years, best before in that window), years 0 = all-time; None when it's not a record (or too few sessions)."""
    if not v:
        return None
    block = next((dd for dd, x in reversed(hist) if x >= v), None)
    if block is None:
        years, win = 0, [x for _, x in hist]
    else:
        years = int((d - block).days // 365.25)
        if years < 1:
            return None
        cutoff = d - dt.timedelta(days=int(years * 365.25))
        win = [x for dd, x in hist if dd > cutoff]
    win = [x for x in win if x]
    if len(win) < min_prior:
        return None
    return years, max(win)


def frame(years):
    return "all-time" if years == 0 else f"{years} yr"


def frame_long(years):
    return "best ever" if years == 0 else f"best in {years} year{'s' if years > 1 else ''}"


def record(kind, label, st, now, before):
    years, _ = st
    return badge(kind, f"{label} · {frame(years)}", f"{frame_long(years)}: {now} (before: {before})", years)


def num(x):
    return f"{x:g}" if isinstance(x, (int, float)) else str(x)


def compute(con):
    con.row_factory = None
    q = con.execute("""
        SELECT w.id, w.date, e.id, e.exercise_id, e.implement, e.brand, e.model, e.options, x.movement_id, m.kind,
               s.id, s.weight_lb, s.reps, s.duration_s, s.distance_mi, s.warmup
        FROM workout w JOIN entry e ON e.workout_id = w.id JOIN exercise x ON x.id = e.exercise_id
        JOIN movement m ON m.id = x.movement_id LEFT JOIN sets s ON s.entry_id = e.id
        ORDER BY w.date, w.id, e.seq, e.id, s.seq, s.id""").fetchall()
    # group rows: workouts -> entries -> sets
    workouts, entries = [], {}
    for wid, date, eid, xid, imp, brand, model, opts, mid, kind, sid, wt, reps, dur, dist, warm in q:
        if not workouts or workouts[-1]["id"] != wid:
            workouts.append({"id": wid, "date": date, "entries": []})
        if eid not in entries:
            entries[eid] = {"id": eid, "setup": (xid, imp, brand, model, opts), "movement": mid, "kind": kind, "sets": [],
                            "d": dt.date.fromisoformat(date)}
            workouts[-1]["entries"].append(entries[eid])
        if sid is not None:
            # pos = set number as shown in the app (warm-ups count towards the numbering, but never earn badges)
            entries[eid]["n_all"] = entries[eid].get("n_all", 0) + 1
            if not warm:
                entries[eid]["sets"].append({"id": sid, "w": wt or 0, "r": reps or 0, "d": dur or 0, "mi": dist or 0,
                                             "pos": entries[eid]["n_all"]})

    out_sets, out_entries, out_workouts = {}, {}, {}
    setup = {}       # setup key -> records so far
    move_count = {}  # movement id -> sessions so far
    last_date, week_streak, last_week, n_workouts = None, 0, None, 0

    for w in workouts:
        if not any(e["sets"] for e in w["entries"]):
            continue
        n_workouts += 1
        d = dt.date.fromisoformat(w["date"])
        wb = []
        if n_workouts % 100 == 0:
            wb.append(badge("nth_workout", f"{n_workouts}th workout"))
        if last_date and (d - last_date).days >= COMEBACK_DAYS:
            wb.append(badge("comeback", "Back at it", f"first workout in {(d - last_date).days} days"))
        week = d - dt.timedelta(days=d.weekday())
        if week != last_week:
            week_streak = week_streak + 1 if last_week and (week - last_week).days == 7 else 1
            last_week = week
            if week_streak in STREAKS:
                wb.append(badge("streak", f"{week_streak}-week streak", f"a workout every week for {week_streak} weeks"))
        last_date = d
        if wb:
            out_workouts[w["id"]] = wb

        for e in w["entries"]:
            if not e["sets"]:
                continue
            # earlier sessions of this setup, oldest first: (date, value) lists per record type
            rec = setup.setdefault(e["setup"], {"n": 0, "top": [], "vol": [], "sets": [], "pos": {}, "longest": [], "farthest": [], "fastest": []})
            eb, sb = [], {}
            day = e["d"]
            if e["kind"] == "strength":
                top = max(e["sets"], key=lambda s: s["w"])
                st = standing(rec["top"], day, top["w"])
                if st:
                    sb.setdefault(top["id"], []).append(record("heaviest", "Heaviest", st, f"{num(top['w'])} lb", f"{num(st[1])} lb"))
                # rep record: more reps than any earlier set at this weight or heavier; the best-standing set wins
                best = None
                for s in e["sets"]:
                    if not s["r"] or not s["w"] or s["id"] in sb:
                        continue
                    st = standing([(dd, r) for dd, w2, r in rec["sets"] if w2 >= s["w"]], day, s["r"])
                    if st and (best is None or (st[0] == 0, st[0]) > (best[1][0] == 0, best[1][0])
                               or ((st[0] == 0, st[0]) == (best[1][0] == 0, best[1][0]) and s["w"] > best[0]["w"])):
                        best = (s, st)
                if best:
                    s, st = best
                    sb.setdefault(s["id"], []).append(record("rep_pr", "Rep record", st, f"{s['r']} reps at {num(s['w'])} lb", f"{st[1]} reps"))
                # hot set: heavier than any earlier set with the same number (skipped when it already has a badge)
                for s in e["sets"]:
                    if s["id"] in sb or not s["w"]:
                        continue
                    st = standing(rec["pos"].get(s["pos"], []), day, s["w"])
                    if st:
                        sb.setdefault(s["id"], []).append(record("hot_set", "Hot start" if s["pos"] == 1 else "Hot set", st,
                                                                 f"set {s['pos']} at {num(s['w'])} lb", f"{num(st[1])} lb"))
                vol = sum(s["w"] * s["r"] for s in e["sets"])
                st = standing(rec["vol"], day, vol, MIN_PRIOR_VOLUME)
                if st:
                    eb.append(record("volume_pr", "Volume record", st, f"{num(round(vol))} lb moved", f"{num(round(st[1]))} lb"))
                rec["top"].append((day, top["w"]))
                rec["vol"].append((day, vol))
                for s in e["sets"]:
                    if s["w"]:
                        rec["pos"].setdefault(s["pos"], []).append((day, s["w"]))
                    if s["w"] and s["r"]:
                        rec["sets"].append((day, s["w"], s["r"]))
            else:
                # cardio and timed holds: longest, plus farthest and fastest for cardio
                checks = [("longest", "Longest", lambda s: s["d"], lambda v: f"{int(v) // 60}:{int(v) % 60:02d}")]
                if e["kind"] == "cardio":
                    checks += [("farthest", "Farthest", lambda s: s["mi"], lambda v: f"{num(round(v, 2))} mi"),
                               ("fastest", "Fastest", lambda s: s["mi"] * 3600 / s["d"] if s["d"] >= FASTEST_MIN_S and s["mi"] else 0,
                                lambda v: f"{num(round(v, 2))} mph")]
                for k, label, val, fmt in checks:
                    top = max(e["sets"], key=val)
                    v = val(top)
                    st = standing(rec[k], day, v)
                    if st:
                        sb.setdefault(top["id"], []).append(record(k, label, st, fmt(v), fmt(st[1])))
                    rec[k].append((day, v))
            rec["n"] += 1
            move_count[e["movement"]] = move_count.get(e["movement"], 0) + 1
            if move_count[e["movement"]] in MOVE_MILESTONES:
                eb.append(badge("nth", f"{move_count[e['movement']]}th time", "sessions of this move, any setup"))
            out_sets.update(sb)
            if eb:
                out_entries[e["id"]] = eb
    return {"sets": out_sets, "entries": out_entries, "workouts": out_workouts}


_cache = {"version": None, "data": None}


def get(con):
    """Badges, recomputed only after the database has changed."""
    v = con.total_changes
    if _cache["version"] != v:
        rf = con.row_factory
        try:
            _cache["data"] = compute(con)
        finally:
            con.row_factory = rf
        _cache["version"] = v
    return _cache["data"]


if __name__ == "__main__":
    import sqlite3, sys
    b = compute(sqlite3.connect(sys.argv[1]))
    print(json.dumps({k: len(v) for k, v in b.items()}))
