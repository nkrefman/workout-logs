"use strict";
// The phone-only version's stand-in for server.py: answers the same requests from one plain object (the "state").
// No storage in here (see local.js), so it can be tested against the Python server (tests/parity.mjs).
//
// The state is the backup file's layout (workout_logs/transfer.py) plus "trash" and "next" (next free id per kind):
// groups, movements, exercises, brands, implements, vocab, settings, workouts > entries > sets.
(function (root) {
const FORMAT = 1, KG = 2.2046226218;
const MODES = ["Free weight", "Machine", "Cable", "Bodyweight", "Cardio"];
const DEFAULT_SETTINGS = { chart_gap_days: 92, chart_range: "all", chart_fit: true, chart_zero: false, last_backup: "", backup_later: "", group_goals: {} };
const LISTS = ["groups", "movements", "exercises", "brands", "implements", "vocab", "workouts"];

// ------------------------------------------------------------ helpers
const clone = x => JSON.parse(JSON.stringify(x));
const fail = msg => { throw new Error(msg); };
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const clock = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const day = s => Math.round(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);   // day number
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const validDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && new Date(day(s) * 864e5).toISOString().slice(0, 10) === s;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const uniq = xs => [...new Set(xs)];
const most = xs => xs.length ? Math.max(...xs) : null;
// Python's round(): exact ties go to the even neighbour
function round(x, n = 0) {
  const p = 10 ** n;
  if (Number.isInteger(x * 2 ** (n + 1)) && Math.abs(x * p % 1) === 0.5) { const f = Math.floor(x * p); return (f % 2 ? f + 1 : f) / p; }
  return Number(x.toFixed(n));
}
const canon = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== null && v !== undefined && v !== "").sort((a, b) => cmp(a[0], b[0])));
const optKey = o => JSON.stringify(canon(o));
const setupKey = e => JSON.stringify([e.exercise_id, e.implement, e.brand, e.model, optKey(e.options)]);

// lookups over the state, rebuilt only when it has changed (st.rev goes up with every write)
const indexes = new WeakMap();
function index(st) {
  let ix = indexes.get(st);
  if (ix && ix.rev === st.rev) return ix;
  ix = { rev: st.rev, group: new Map(st.groups.map(g => [g.id, g])), move: new Map(st.movements.map(m => [m.id, m])),
    exercise: new Map(st.exercises.map(x => [x.id, x])), badges: null };
  ix.workouts = [...st.workouts].sort((a, b) => cmp(a.date, b.date) || a.id - b.id);   // oldest first
  ix.all = [];
  for (const w of ix.workouts) for (const e of [...w.entries].sort((a, b) => a.seq - b.seq || a.id - b.id)) {
    const x = ix.exercise.get(e.exercise_id);
    ix.all.push({ e, w, x, m: ix.move.get(x.movement_id) });
  }
  indexes.set(st, ix);
  return ix;
}
const setsOf = e => [...e.sets].sort((a, b) => a.seq - b.seq || a.id - b.id);
const worked = e => e.sets.some(s => !s.warmup);
const row = r => ({ ...clone(r.e), workout_id: r.w.id, date: r.w.date, display_name: r.x.display_name, mode: r.x.mode, movement_id: r.x.movement_id,
  movement: r.m.name, kind: r.m.kind, options: canon(r.e.options), sets: setsOf(r.e).map(s => ({ ...s, entry_id: r.e.id })) });
const newest = (a, b) => cmp(b.w.date, a.w.date) || b.e.id - a.e.id;

// ------------------------------------------------------------ badges (a copy of workout_logs/badges.py; see there for the rules)
const MIN_PRIOR = 2, MIN_PRIOR_VOLUME = 3, COMEBACK_DAYS = 14, FASTEST_MIN_S = 600;
const MOVE_MILESTONES = new Set([10, 25, 50, 100, 150, 200, 250, 300, 400, 500]), STREAKS = new Set([4, 8, 12, 26, 52]);
const gnum = x => String(Number(Number(x).toPrecision(6)));
function badge(k, label, detail = "", yrs) { const b = { k, label, detail }; if (yrs !== undefined) b.yrs = yrs; return b; }
function standing(hist, d, v, minPrior = MIN_PRIOR) {
  if (!v) return null;
  let block = null;
  for (let i = hist.length - 1; i >= 0; i--) if (hist[i][1] >= v) { block = hist[i][0]; break; }
  let years = 0, win = hist;
  if (block !== null) {
    years = Math.floor((d - block) / 365.25);
    if (years < 1) return null;
    const cutoff = d - Math.trunc(years * 365.25);
    win = hist.filter(h => h[0] > cutoff);
  }
  win = win.map(h => h[1]).filter(Boolean);
  return win.length < minPrior ? null : [years, Math.max(...win)];
}
function record(k, label, [years], now, before) {
  return badge(k, `${label} · ${years ? `${years} yr` : "all-time"}`,
    `${years ? `best in ${years} year${years > 1 ? "s" : ""}` : "best ever"}: ${now} (before: ${before})`, years);
}
function badges(st) {
  const ix = index(st);
  if (ix.badges) return ix.badges;
  const out = { sets: new Map(), entries: new Map(), workouts: new Map() };
  const setup = new Map(), count = new Map();
  let last = null, streak = 0, lastWeek = null, n = 0;
  const byW = new Map();
  for (const r of ix.all) { if (!byW.has(r.w.id)) byW.set(r.w.id, []); byW.get(r.w.id).push(r); }
  for (const w of ix.workouts) {
    const es = (byW.get(w.id) || []).map(r => ({ id: r.e.id, key: setupKey(r.e), movement: r.m.id, kind: r.m.kind,
      sets: setsOf(r.e).map((s, i) => ({ id: s.id, w: s.weight_lb || 0, r: s.reps || 0, d: s.duration_s || 0, mi: s.distance_mi || 0, pos: i + 1, warm: s.warmup })).filter(s => !s.warm) }))
      .filter(e => e.sets.length);
    if (!es.length) continue;
    n++;
    const d = day(w.date), wb = [];
    if (n % 100 === 0) wb.push(badge("nth_workout", `${n}th workout`));
    if (last !== null && d - last >= COMEBACK_DAYS) wb.push(badge("comeback", "Back at it", `first workout in ${d - last} days`));
    const week = d - (d + 3) % 7;   // Monday
    if (week !== lastWeek) {
      streak = lastWeek !== null && week - lastWeek === 7 ? streak + 1 : 1;
      lastWeek = week;
      if (STREAKS.has(streak)) wb.push(badge("streak", `${streak}-week streak`, `a workout every week for ${streak} weeks`));
    }
    last = d;
    if (wb.length) out.workouts.set(w.id, wb);
    for (const e of es) {
      if (!setup.has(e.key)) setup.set(e.key, { top: [], vol: [], sets: [], pos: new Map(), longest: [], farthest: [], fastest: [] });
      const rec = setup.get(e.key), eb = [];
      const give = (s, b) => { if (!out.sets.has(s.id)) out.sets.set(s.id, []); out.sets.get(s.id).push(b); };
      const top = val => e.sets.reduce((a, s) => val(s) > val(a) ? s : a);
      if (e.kind === "strength") {
        const t = top(s => s.w);
        let x = standing(rec.top, d, t.w);
        if (x) give(t, record("heaviest", "Heaviest", x, `${gnum(t.w)} lb`, `${gnum(x[1])} lb`));
        let best = null;
        for (const s of e.sets) {
          if (!s.r || !s.w || out.sets.has(s.id)) continue;
          x = standing(rec.sets.filter(q => q[1] >= s.w).map(q => [q[0], q[2]]), d, s.r);
          if (!x) continue;
          const rank = y => y[0] === 0 ? Infinity : y[0];   // all-time beats any number of years
          if (!best || rank(x) > rank(best[1]) || (rank(x) === rank(best[1]) && s.w > best[0].w)) best = [s, x];
        }
        if (best) give(best[0], record("rep_pr", "Rep record", best[1], `${best[0].r} reps at ${gnum(best[0].w)} lb`, `${best[1][1]} reps`));
        for (const s of e.sets) {
          if (out.sets.has(s.id) || !s.w) continue;
          x = standing(rec.pos.get(s.pos) || [], d, s.w);
          if (x) give(s, record("hot_set", s.pos === 1 ? "Hot start" : "Hot set", x, `set ${s.pos} at ${gnum(s.w)} lb`, `${gnum(x[1])} lb`));
        }
        const vol = sum(e.sets, s => s.w * s.r);
        x = standing(rec.vol, d, vol, MIN_PRIOR_VOLUME);
        if (x) eb.push(record("volume_pr", "Volume record", x, `${gnum(round(vol))} lb moved`, `${gnum(round(x[1]))} lb`));
        rec.top.push([d, t.w]); rec.vol.push([d, vol]);
        for (const s of e.sets) {
          if (s.w) { if (!rec.pos.has(s.pos)) rec.pos.set(s.pos, []); rec.pos.get(s.pos).push([d, s.w]); }
          if (s.w && s.r) rec.sets.push([d, s.w, s.r]);
        }
      } else {
        const checks = [["longest", "Longest", s => s.d, v => `${Math.floor(v / 60)}:${pad(Math.trunc(v) % 60)}`]];
        if (e.kind === "cardio") checks.push(["farthest", "Farthest", s => s.mi, v => `${gnum(round(v, 2))} mi`],
          ["fastest", "Fastest", s => s.d >= FASTEST_MIN_S && s.mi ? s.mi * 3600 / s.d : 0, v => `${gnum(round(v, 2))} mph`]);
        for (const [k, label, val, fmt] of checks) {
          const t = top(val), v = val(t), x = standing(rec[k], d, v);
          if (x) give(t, record(k, label, x, fmt(v), fmt(x[1])));
          rec[k].push([d, v]);
        }
      }
      const c = (count.get(e.movement) || 0) + 1;
      count.set(e.movement, c);
      if (MOVE_MILESTONES.has(c)) eb.push(badge("nth", `${c}th time`, "sessions of this move, any setup"));
      if (eb.length) out.entries.set(e.id, eb);
    }
  }
  return ix.badges = out;
}

// ------------------------------------------------------------ reads
const usedModels = (st, brand) => uniq(index(st).all.filter(r => r.e.brand === brand && r.e.model).map(r => r.e.model));
function usedChoices(st) {
  const out = {};
  for (const { e } of index(st).all) for (const [k, v] of Object.entries(canon(e.options))) (out[k] ||= new Set()).add(v);
  return out;
}
function meta(st) {
  const ix = index(st), use = new Map();
  for (const { e, w } of ix.all) { const u = use.get(e.exercise_id) || { n: 0, last: null }; u.n++; u.last = w.date; use.set(e.exercise_id, u); }
  const exercises = st.exercises.map(x => ({ ...x, times: use.get(x.id)?.n || 0, last: use.get(x.id)?.last || null }));
  const movements = st.movements.map(m => {
    const xs = exercises.filter(x => x.movement_id === m.id);
    return { ...m, muscle_group: ix.group.get(m.muscle_group_id).name, times: sum(xs, x => x.times), last: xs.map(x => x.last).filter(Boolean).sort().pop() || null };
  });
  const logged = usedChoices(st);
  return { groups: [...st.groups].sort((a, b) => a.sort - b.sort), movements, exercises,
    brands: [...st.brands].sort((a, b) => a.sort - b.sort || cmp(a.name, b.name)).map(b => ({ ...b, times: ix.all.filter(r => r.e.brand === b.name).length, used_models: usedModels(st, b.name) })),
    implements: [...st.implements].sort((a, b) => cmp(a.mode, b.mode) || a.sort - b.sort || cmp(a.name, b.name)),
    vocab: Object.fromEntries(st.vocab.map(v => [v.key, { label: v.label, vals: v.vals, used: [...(logged[v.key] || [])].sort() }])), modes: MODES };
}
// main muscle groups of a workout, in the order they were first worked
function groupNames(st, w) {
  const ix = index(st), first = new Map();
  for (const e of w.entries) {
    const g = ix.group.get(ix.move.get(ix.exercise.get(e.exercise_id).movement_id).muscle_group_id);
    if (!first.has(g) || e.seq < first.get(g)) first.set(g, e.seq);
  }
  return [...first].sort((a, b) => a[1] - b[1] || a[0].sort - b[0].sort).map(x => x[0].name);
}
const bare = w => { const { entries, ...rest } = w; return rest; };
function workout(st, id) {
  const w = st.workouts.find(x => x.id === id);
  if (!w) return null;
  const b = badges(st), groups = groupNames(st, w);
  const entries = index(st).all.filter(r => r.w === w).map(row);
  for (const e of entries) { e.badges = b.entries.get(e.id) || []; for (const s of e.sets) s.badges = b.sets.get(s.id) || []; }
  return { ...bare(w), entries, groups, title: groups.join(" + "), badges: b.workouts.get(id) || [] };
}
function workouts(st, { before, after, limit = 30 }) {
  const b = badges(st), ix = index(st);
  return ix.workouts.filter(w => (!before || w.date < before) && (!after || w.date >= after)).reverse().slice(0, +limit).map(w => {
    const groups = groupNames(st, w), es = [...w.entries].sort((p, q) => p.seq - q.seq || p.id - q.id);
    const items = [];
    for (const e of es) {
      const x = ix.exercise.get(e.exercise_id), grp = ix.group.get(ix.move.get(x.movement_id).muscle_group_id).name;
      if (!items.some(i => i.name === x.display_name && i.grp === grp)) items.push({ name: x.display_name, grp });
    }
    return { ...bare(w), moves: es.length, sets: sum(es, e => e.sets.length), groups, title: groups.join(" + "), names: uniq(items.map(i => i.name)),
      badges: b.workouts.get(w.id) || [], records: sum(es, e => (b.entries.get(e.id) || []).length + sum(e.sets, s => (b.sets.get(s.id) || []).length)), items };
  });
}
function due(st) {
  const ix = index(st), goals = st.settings.group_goals || {};
  return [...st.groups].sort((a, b) => a.sort - b.sort).map(g => {
    const mine = ix.all.filter(r => r.m.muscle_group_id === g.id);
    const dates = uniq(mine.filter(r => worked(r.e)).map(r => r.w.date)), last = dates[dates.length - 1] || null;
    // how often lately: median days between sessions in the last year, ignoring breaks of a month or more
    const ds = dates.filter(d => d >= daysAgo(365)).map(day);
    const gaps = ds.slice(1).map((d, i) => d - ds[i]).filter(x => x < 30).sort((a, b) => a - b);
    const typical = gaps.length >= 3 ? gaps[Math.floor(gaps.length / 2)] : null;
    const then = last ? mine.filter(r => r.w.date === last).sort((a, b) => a.e.seq - b.e.seq) : [];
    return { group_id: g.id, group: g.name, last, typical, goal: goals[g.name] ?? (typical || 0), goal_set: g.name in goals,
      last_moves: uniq(then.map(r => r.x.display_name)), last_movement_ids: uniq(then.map(r => r.m.id)) };
  });
}
function recentCounts(st) {
  const since = daysAgo(183), days = {};
  for (const r of index(st).all) if (r.w.date >= since && worked(r.e)) (days[r.m.id] ||= new Set()).add(r.w.date);
  return Object.fromEntries(Object.entries(days).map(([k, v]) => [k, v.size]));
}
function lastTime(st, q) {
  const xid = +q.exercise_id, before = +(q.before_workout || 0), upto = st.workouts.find(w => w.id === before)?.date || "9999-12-31";
  const mine = index(st).all.filter(r => r.e.exercise_id === xid && r.w.id !== before && r.w.date <= upto).sort(newest);
  const want = optKey(JSON.parse(q.options || "{}"));
  const same = mine.filter(r => r.e.implement === (q.implement || "") && r.e.brand === (q.brand || "") && r.e.model === (q.model || "") && optKey(r.e.options) === want).slice(0, 3).map(row);
  return { same: same[0] || null, recent: same, any: mine.length ? row(mine[0]) : null };
}
function combos(st, q) {
  const by = new Map();
  for (const { e, w, x } of index(st).all) {
    if (x.movement_id !== +q.movement_id) continue;
    const k = setupKey(e);
    if (!by.has(k)) by.set(k, { exercise_id: x.id, display_name: x.display_name, mode: x.mode, implement: e.implement, brand: e.brand, model: e.model, options: canon(e.options), times: 0, last: null });
    const c = by.get(k); c.times++; c.last = w.date;
  }
  return [...by.values()].sort((a, b) => cmp(b.last, a.last) || b.times - a.times);
}
function history(st, q) {
  const mid = +q.movement_id, series = new Map();
  for (const r of index(st).all.filter(x => x.m.id === mid).sort((a, b) => cmp(a.w.date, b.w.date) || a.e.id - b.e.id)) {
    const { e, w, x, m } = r, sets = setsOf(e), real = sets.filter(s => !s.warmup), work = real.length ? real : sets;
    const p = { date: w.date, entry_id: e.id, workout_id: w.id, sets: sets.length };
    if (m.kind === "cardio") {
      const dur = sum(work, s => s.duration_s || 0), dist = sum(work, s => s.distance_mi || 0);
      Object.assign(p, { duration_min: dur ? round(dur / 60, 4) : null, distance_mi: dist ? round(dist, 2) : null, pace_min_mi: dur && dist ? round(dur / 60 / dist, 2) : null,
        mph: dur && dist ? round(dist / (dur / 3600), 2) : null, resistance: most(work.map(s => s.resistance).filter(v => v != null)), calories: sum(work, s => s.calories || 0) || null });
    } else if (m.kind === "timed") {
      p.duration_s = most(work.map(s => s.duration_s || 0));
      p.by_set = real.map(s => ({ duration_s: s.duration_s }));
    } else {
      const ws = work.filter(s => s.reps);
      Object.assign(p, { top_weight: most(ws.map(s => s.weight_lb || 0)), est_1rm: ws.length ? round(Math.max(...ws.map(s => (s.weight_lb || 0) * (1 + s.reps / 30))), 1) || null : null,
        volume: round(sum(ws, s => (s.weight_lb || 0) * s.reps)) || null, reps: sum(ws, s => s.reps) || null });
      p.by_set = real.map(s => ({ w: s.weight_lb || 0, r: s.reps || 0 }));
    }
    const k = JSON.stringify([x.display_name, e.implement, e.brand, e.model, optKey(e.options)]);
    if (!series.has(k)) series.set(k, { display_name: x.display_name, mode: x.mode, implement: e.implement, brand: e.brand, model: e.model, options: canon(e.options), kind: m.kind, points: [] });
    const pts = series.get(k).points;
    if (!pts.length || pts[pts.length - 1].date !== p.date) pts.push(p);   // one point per day per combination
  }
  return { movement: st.movements.find(m => m.id === mid) || null, series: [...series.values()].sort((a, b) => b.points.length - a.points.length || cmp(a.display_name, b.display_name)) };
}
function groupHistory(st, q) {
  const gid = +q.group_id, g = st.groups.find(x => x.id === gid), days = new Map();
  for (const { e, w, m } of index(st).all.filter(r => r.m.muscle_group_id === gid).sort((a, b) => cmp(a.w.date, b.w.date) || a.e.id - b.e.id)) {
    if (!days.has(w.date)) days.set(w.date, { date: w.date, workout_id: w.id, moves: new Set(), volume: 0, reps: 0, sets: 0, secs: 0, dist: 0, cal: 0 });
    const d = days.get(w.date);
    d.moves.add(m.name);
    for (const s of setsOf(e)) {
      if (s.warmup) continue;
      d.sets++; d.reps += s.reps || 0; d.volume += (s.weight_lb || 0) * (s.reps || 0); d.secs += s.duration_s || 0; d.dist += s.distance_mi || 0; d.cal += s.calories || 0;
    }
  }
  const points = [...days.values()].map(d => ({ date: d.date, workout_id: d.workout_id, moves: d.moves.size, sets: d.sets || null, volume: round(d.volume) || null, reps: d.reps || null,
    duration_min: round(d.secs / 60, 4) || null, distance_mi: round(d.dist, 2) || null, calories: round(d.cal) || null }));
  const kind = g.name === "Cardio" ? "group_cardio" : "group";
  return { movement: { id: null, name: g.name, kind, muscle_group_id: gid },
    series: points.length ? [{ display_name: `All ${g.name} moves`, mode: "", implement: "", brand: "", model: "", options: {}, kind, points }] : [] };
}

// ------------------------------------------------------------ writes (they change the state; local.js saves it only if nothing throws)
const newId = (st, kind) => st.next[kind]++;
const nextSeq = xs => xs.length ? Math.max(...xs.map(x => x.seq)) + 1 : 0;
function findEntry(st, id) { for (const w of st.workouts) for (const e of w.entries) if (e.id === id) return [e, w]; return fail("that move is no longer in the workout"); }
function findSet(st, id) { for (const w of st.workouts) for (const e of w.entries) for (const s of e.sets) if (s.id === id) return [s, e]; return fail("that set is already gone"); }
function checkWarmup(e, id, warm) {
  const sets = setsOf(e), i = id === null ? sets.length : sets.findIndex(s => s.id === id);
  if (warm && sets.slice(0, i).some(s => !s.warmup)) fail("only the first sets of a move can be warm-ups");
  if (!warm && sets.slice(i + 1).some(s => s.warmup)) fail("a later set is still a warm-up; un-mark that one first");
}
const REAL = ["weight_lb", "entered_weight", "distance_mi", "resistance", "incline", "calories", "speed_mph"], INT = ["reps", "duration_s", "avg_hr", "spm"];
const EMPTY_SET = { time: null, weight_lb: null, reps: null, entered_unit: "lb", entered_weight: null, duration_s: null, distance_mi: null, resistance: null,
  incline: null, calories: null, avg_hr: null, spm: null, speed_mph: null, warmup: 0, notes: "" };
function cleanSet(b) {
  const s = {};
  for (const k of Object.keys(EMPTY_SET)) if (k in b) s[k] = b[k];
  for (const k of [...REAL, ...INT]) if (k in s) {
    if (s[k] === null || s[k] === "") { s[k] = null; continue; }
    s[k] = Number(s[k]);
    if (!Number.isFinite(s[k])) fail(`${k} isn't a number`);
    if (INT.includes(k)) s[k] = Math.trunc(s[k]);
  }
  if ("entered_weight" in s) {
    s.entered_unit = s.entered_unit || "lb";
    s.weight_lb = s.entered_weight === null ? null : s.entered_unit === "kg" ? round(s.entered_weight * KG, 1) : s.entered_weight;
  }
  if ("warmup" in s) s.warmup = s.warmup ? 1 : 0;
  if ("notes" in s) s.notes = s.notes || "";
  return s;
}
const setRow = (s, e) => ({ ...s, entry_id: e.id });

function post(st, path, b) {
  if (path === "/api/workout") {
    const w = { id: newId(st, "workout"), date: b.date || today(), start_time: b.start_time || clock(), name: b.name || "", notes: b.notes || "", source: "app", entries: [] };
    st.workouts.push(w); st.rev++;
    return workout(st, w.id);
  }
  if (path === "/api/import") return importLog(st, b);
  if (path === "/api/restore") {
    const i = st.trash.findIndex(t => t.id === +b.trash_id);
    if (i < 0) fail("nothing to restore");
    const w = st.trash.splice(i, 1)[0].workout;
    st.workouts.push(w); st.rev++;
    return workout(st, w.id);
  }
  if (path === "/api/entry") {
    const w = st.workouts.find(x => x.id === +b.workout_id) || fail("that workout is gone");
    if (!st.exercises.some(x => x.id === +b.exercise_id)) fail("that move is gone");
    const e = { exercise_id: +b.exercise_id, implement: b.implement || "", brand: b.brand || "", model: b.model || "", options: canon(b.options) };
    const old = w.entries.find(x => setupKey(x) === setupKey(e));
    if (old) return { id: old.id, existing: true };
    const id = newId(st, "entry");
    w.entries.push({ id, seq: nextSeq(w.entries), ...e, notes: "", sets: [] });
    return { id, existing: false };
  }
  if (path === "/api/set") {
    const [e] = findEntry(st, +b.entry_id), s = cleanSet(b);
    if (s.warmup) checkWarmup(e, null, true);
    const full = { id: newId(st, "set"), seq: nextSeq(e.sets), ...EMPTY_SET, time: clock(), ...s };
    e.sets.push(full);
    return setRow(full, e);
  }
  if (path === "/api/brand") {
    const name = b.name.trim(), models = (b.models || []).filter(Boolean), old = st.brands.find(x => x.name === name);
    if (!name) fail("the brand needs a name");
    const used = usedModels(st, name);
    if (old && old.models.some(m => !models.includes(m) && used.includes(m))) fail("this model is in a workout, so it can't be deleted");
    const row = old || { id: newId(st, "brand"), name, sort: 50 };
    Object.assign(row, { resistance: b.resistance ? 1 : 0, cardio: b.cardio ? 1 : 0, models });
    if (!old) st.brands.push(row);
    return { ok: true };
  }
  if (path === "/api/implement") {
    const name = b.name.trim();
    if (name && !st.implements.some(x => x.name === name)) st.implements.push({ id: newId(st, "implement"), name, mode: b.mode, sort: 50 });
    return { ok: true };
  }
  if (path === "/api/vocab") {
    const key = b.key.trim().toLowerCase(), vals = (b.vals || []).filter(Boolean), old = st.vocab.find(v => v.key === key), used = usedChoices(st)[key];
    if (old && used && old.vals.some(v => !vals.includes(v) && used.has(v))) fail("this choice is in a workout, so it can't be deleted");
    const label = b.label || key[0].toUpperCase() + key.slice(1);
    if (old) Object.assign(old, { label, vals }); else st.vocab.push({ key, label, vals });
    return { ok: true };
  }
  if (path === "/api/movement-choice") {
    const m = st.movements.find(x => x.id === +b.movement_id) || fail("that move is gone");
    if (m.option_vals[b.key] && !m.option_vals[b.key].includes(b.val)) m.option_vals[b.key].push(b.val);
    return { ok: true };
  }
  if (path === "/api/movement") {
    const common = { option_keys: b.option_keys || [], option_vals: b.option_vals || {}, description: b.description || "", secondary_groups: b.secondary_groups || [] };
    let m;
    if (b.id) { m = st.movements.find(x => x.id === +b.id) || fail("that move is gone"); Object.assign(m, common, { hidden: b.hidden ? 1 : 0 }); }
    else {
      const name = b.name.trim(), g = st.groups.find(x => x.name === b.muscle_group) || fail("pick a body part");
      if (!name) fail("the move needs a name");
      if (st.movements.some(x => x.name === name)) fail(`${name} is already there`);
      m = { id: newId(st, "movement"), name, muscle_group_id: g.id, kind: b.kind || "strength", ...common, hidden: 0 };
      st.movements.push(m);
    }
    for (const [mode, name] of Object.entries(b.exercises || {})) {
      const x = st.exercises.find(y => y.movement_id === m.id && y.mode === mode);
      if (x) x.display_name = name.trim(); else st.exercises.push({ id: newId(st, "exercise"), movement_id: m.id, mode, display_name: name.trim(), hidden: 0 });
    }
    return { id: m.id };
  }
  return fail("not found");
}
function put(st, path, b) {
  if (path === "/api/settings") {
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in b) st.settings[k] = b[k];
    return { ...st.settings };
  }
  const [, , kind, ident] = path.split("/"), id = +ident;
  if (kind === "set") {
    const [cur, e] = findSet(st, id), s = cleanSet(b);
    if ("warmup" in s && !!s.warmup !== !!cur.warmup) checkWarmup(e, id, !!s.warmup);   // only check changes, so older sets stay editable
    Object.assign(cur, s);
    return setRow(cur, e);
  }
  if (kind === "workout") {
    const w = st.workouts.find(x => x.id === id) || fail("that workout is gone");
    if ("date" in b && !validDate(b.date)) fail("pick a date");
    for (const k of ["date", "start_time", "name", "notes"]) if (k in b) w[k] = b[k];
    st.rev++;
    return workout(st, id);
  }
  if (kind === "entry") { if ("notes" in b) findEntry(st, id)[0].notes = b.notes; return { ok: true }; }
  return fail("not found");
}
function del(st, path) {
  const [, , kind, ident] = path.split("/"), id = +ident, drop = (xs, x) => xs.splice(xs.indexOf(x), 1);
  if (kind === "workout") {
    const w = st.workouts.find(x => x.id === id);
    if (!w) return { ok: true, trash_id: null };
    drop(st.workouts, w);
    const t = { id: newId(st, "trash"), deleted_at: `${today()} ${clock()}`, workout: w };
    st.trash.push(t);
    st.trash = st.trash.slice(-20);
    return { ok: true, trash_id: t.id };
  }
  if (kind === "entry") { const [e, w] = findEntry(st, id); drop(w.entries, e); return { ok: true }; }
  if (kind === "set") { const [s, e] = findSet(st, id); drop(e.sets, s); return { ok: true }; }
  if (kind === "movement") {
    const m = st.movements.find(x => x.id === id) || fail("that move is already gone");
    if (index(st).all.some(r => r.m === m)) fail("this move is in a workout, so it can only be hidden");
    // a deleted workout can still be put back, so its moves have to stay
    if (st.trash.some(t => t.workout.entries.some(e => st.exercises.find(x => x.id === e.exercise_id)?.movement_id === id))) fail("this move is in a workout you deleted recently, so it can only be hidden");
    drop(st.movements, m);
    st.exercises = st.exercises.filter(x => x.movement_id !== id);
    return { ok: true };
  }
  if (kind === "brand") {
    const b = st.brands.find(x => x.id === id) || fail("that brand is already gone");
    if (index(st).all.some(r => r.e.brand === b.name)) fail("this brand is in a workout, so it can only be switched off");
    drop(st.brands, b);
    return { ok: true };
  }
  if (kind === "option") {
    const key = decodeURIComponent(ident);
    if (usedChoices(st)[key]) fail("this option is in a workout, so it can't be deleted");
    for (const m of st.movements) { m.option_keys = m.option_keys.filter(k => k !== key); delete m.option_vals[key]; }
    st.vocab = st.vocab.filter(v => v.key !== key);
    return { ok: true };
  }
  return fail("not found");
}

// ------------------------------------------------------------ a new log, and backup files
function counters(st) {
  const top = xs => xs.reduce((a, x) => Math.max(a, x.id), 0) + 1, es = st.workouts.flatMap(w => w.entries);
  st.next = { workout: top(st.workouts), entry: top(es), set: top(es.flatMap(e => e.sets)), movement: top(st.movements), exercise: top(st.exercises),
    brand: top(st.brands), implement: top(st.implements), trash: 1 };
  return st;
}
function fresh(starter) {
  const st = { rev: 1, settings: { ...DEFAULT_SETTINGS }, trash: [], workouts: [], exercises: [], implements: [],
    groups: starter.groups.map((name, i) => ({ id: i + 1, name, sort: i })) };
  st.movements = starter.movements.map((m, i) => ({ id: i + 1, name: m.name, muscle_group_id: st.groups.find(g => g.name === m.group).id, secondary_groups: m.secondary_groups,
    kind: m.kind, option_keys: Object.keys(m.options), option_vals: m.options, description: m.description, hidden: 0 }));
  starter.movements.forEach((m, i) => { for (const [mode, name] of Object.entries(m.exercises)) st.exercises.push({ id: st.exercises.length + 1, movement_id: i + 1, mode, display_name: name, hidden: 0 }); });
  st.brands = starter.brands.map((b, i) => ({ id: i + 1, ...b, sort: i }));
  for (const [mode, names] of Object.entries(starter.implements)) names.forEach((name, i) => st.implements.push({ id: st.implements.length + 1, name, mode, sort: i }));
  st.vocab = Object.entries(starter.vocab).map(([key, v]) => ({ key, ...v }));
  return counters(clone(st));
}
function exportLog(st) {
  const d = new Date(), out = { app: "workout-logs", format: FORMAT, exported_at: `${ymd(d)}T${clock()}:${pad(d.getSeconds())}`, settings: st.settings };
  for (const k of LISTS) out[k] = st[k];
  return clone(out);
}
function checkLog(d) {
  if (!d || d.app !== "workout-logs") fail("this isn't a Workout Logs backup");
  if (d.format !== FORMAT) fail("this backup was made by a newer version of the app");
  for (const k of LISTS) if (!Array.isArray(d[k])) fail(`the backup is incomplete (${k} is missing)`);
  const isId = x => Number.isInteger(x) && x > 0, bad = what => fail(`the backup is damaged (${what})`);
  for (const k of LISTS) if (k !== "vocab" && (d[k].some(x => !isId(x.id)) || new Set(d[k].map(x => x.id)).size !== d[k].length)) bad(k);
  const groups = new Set(d.groups.map(g => g.id)), moves = new Set(d.movements.map(m => m.id)), exercises = new Set(d.exercises.map(x => x.id));
  if (d.movements.some(m => !groups.has(m.muscle_group_id) || !Array.isArray(m.option_keys) || !Array.isArray(m.secondary_groups) || !m.option_vals) || d.exercises.some(x => !moves.has(x.movement_id))) bad("a move is missing");
  const seenE = new Set(), seenS = new Set();
  for (const w of d.workouts) {
    if (!validDate(String(w.date))) bad("a workout has no valid date");
    if (!Array.isArray(w.entries)) bad(`the workout on ${w.date}`);
    for (const e of w.entries) {
      if (!exercises.has(e.exercise_id) || !isId(e.id) || seenE.has(e.id) || !Array.isArray(e.sets)) bad(`the workout on ${w.date}`);
      seenE.add(e.id);
      for (const s of e.sets) { if (!isId(s.id) || seenS.has(s.id)) bad(`the workout on ${w.date}`); seenS.add(s.id); }
    }
  }
}
function importLog(st, d) {
  checkLog(d);
  d = clone(d);
  for (const k of LISTS) st[k] = d[k];
  st.settings = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (d.settings && k in d.settings) st.settings[k] = d.settings[k];
  Object.assign(st.settings, { last_backup: today(), backup_later: "" });
  st.trash = [];
  counters(st);
  return { ok: true };
}

// ------------------------------------------------------------ one request
const READS = { "/api/meta": meta, "/api/workouts": workouts, "/api/due": due, "/api/recent-counts": recentCounts, "/api/last": lastTime, "/api/combos": combos,
  "/api/history": history, "/api/group-history": groupHistory, "/api/settings": st => ({ ...st.settings }), "/api/export": exportLog,
  "/api/first-date": st => ({ date: index(st).workouts[0]?.date || null }),
  "/api/move-history": (st, q) => index(st).all.filter(r => r.m.id === +q.movement_id).sort(newest).slice(0, +(q.limit || 400)).map(row) };
function handle(st, method, url, body = {}) {
  const [path, query] = url.split("?");
  if (method === "GET") {
    if (path.startsWith("/api/workout/")) return clone(workout(st, +path.split("/")[3]));
    if (!READS[path]) fail("not found");
    return clone(READS[path](st, Object.fromEntries(new URLSearchParams(query || ""))));
  }
  const out = method === "POST" ? post(st, path, clone(body)) : method === "PUT" ? put(st, path, clone(body)) : method === "DELETE" ? del(st, path) : fail("not found");
  st.rev++;
  return clone(out);
}
root.WLCore = { fresh, handle, exportLog, importLog, checkLog, FORMAT };
if (typeof module !== "undefined") module.exports = root.WLCore;
})(typeof window !== "undefined" ? window : globalThis);
