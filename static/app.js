"use strict";
// Workout Logs front end. Plain JS, no build step.
const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
let META = null;

// ------------------------------------------------------------ helpers
async function api(method, path, body) {
  if (window.WL_LOCAL) return WL_REQUEST(method, path, body);   // phone-only version: the log is in this browser (local.js)
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const get = p => api("GET", p);
function h(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function num(x) { if (x == null || x === "") return ""; const n = Number(x); return Number.isInteger(n) ? String(n) : String(+n.toFixed(2)); }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function nice(date) {
  const d = new Date(date + "T12:00");
  return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: date.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric" });
}
function toast(msg, ms = 1800) { const t = h(`<div class="toast">${esc(msg)}</div>`); document.body.append(t); setTimeout(() => t.remove(), ms); }
// ------------------------------------------------------------ badges (worked out on the server, see workout_logs/badges.py)
const BADGE_ICON = { heaviest: "🏆", hot_set: "🔥", rep_pr: "💪", volume_pr: "📈", longest: "⏱️", farthest: "📏", fastest: "⚡",
  nth: "🎯", nth_workout: "🎉", streak: "📆", comeback: "👋" };
const badgeHtml = bs => (bs || []).map(b => `<span class="bdg bdg-${b.k}${b.yrs ? " bdg-yr" : ""}" data-detail="${esc(b.detail ? `${b.label}: ${b.detail}` : b.label)}">${BADGE_ICON[b.k] || "🏅"} ${esc(b.label)}</span>`).join("");
// tapping a badge says what it was for (and doesn't open the set or the workout underneath)
document.addEventListener("click", ev => {
  const b = ev.target.closest(".bdg"); if (!b) return;
  ev.stopPropagation(); ev.preventDefault(); toast(b.dataset.detail, 3000);
}, true);
const seenBadges = {};   // workout id -> badge keys shown last time, to cheer when logging a set earns a new one
function equip(e) { return e.implement || [e.brand, e.model].filter(Boolean).join(" ") || ""; }
function optTags(o) { return Object.entries(o || {}).map(([k, v]) => `<span class="tag">${esc(v === "yes" ? (META.vocab[k]?.label || k) : v)}</span>`).join(""); }
function setupText(e) { return [equip(e), ...Object.entries(e.options || {}).map(([k, v]) => v === "yes" ? (META.vocab[k]?.label || k) : v)].filter(Boolean).join(" · "); }
// ------------------------------------------------------------ body-part icons
// A small figure with the worked area lit in the group's colour (Cardio is a heart).
const GROUP_COLOR = { "Chest": "#e4572e", "Upper Back": "#2a9d8f", "Lower Back": "#9b5de5", "Shoulders": "#f4a261", "Biceps": "#3a86ff",
  "Triceps": "#5e60ce", "Legs": "#43aa8b", "Abs": "#e9b949", "Full Body": "#d6409f", "Cardio": "#e63946" };
// One smooth outline (torso + legs) and two arms, defined once in a hidden <svg> and reused by every icon.
// Outlines come from hand-placed points smoothed into curves (see tools/figure_paths.py).
const FIG_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <path id="bp-body" d="M21.90 11.40C22.62 11.77 21.80 13.03 22.40 13.60C23.00 14.17 24.50 14.42 25.50 14.80C26.50 15.18 27.88 15.20 28.40 15.90C28.92 16.60 28.68 17.82 28.60 19.00C28.52 20.18 28.20 21.57 27.90 23.00C27.60 24.43 26.97 26.27 26.80 27.60C26.63 28.93 26.73 29.83 26.90 31.00C27.07 32.17 27.63 33.18 27.80 34.60C27.97 36.02 28.02 37.85 27.90 39.50C27.78 41.15 27.37 43.12 27.10 44.50C26.83 45.88 26.35 46.63 26.30 47.80C26.25 48.97 26.83 50.13 26.80 51.50C26.77 52.87 26.42 54.65 26.10 56.00C25.78 57.35 24.93 58.65 24.90 59.60C24.87 60.55 25.95 61.17 25.90 61.70C25.85 62.23 25.22 62.65 24.60 62.80C23.98 62.95 22.65 63.00 22.20 62.60C21.75 62.20 21.92 61.25 21.90 60.40C21.88 59.55 22.13 58.82 22.10 57.50C22.07 56.18 21.77 54.08 21.70 52.50C21.63 50.92 21.75 49.58 21.70 48.00C21.65 46.42 21.52 44.53 21.40 43.00C21.28 41.47 21.23 39.80 21.00 38.80C20.77 37.80 20.33 37.00 20.00 37.00C19.67 37.00 19.23 37.80 19.00 38.80C18.77 39.80 18.72 41.47 18.60 43.00C18.48 44.53 18.35 46.42 18.30 48.00C18.25 49.58 18.37 50.92 18.30 52.50C18.23 54.08 17.93 56.18 17.90 57.50C17.87 58.82 18.12 59.55 18.10 60.40C18.08 61.25 18.25 62.20 17.80 62.60C17.35 63.00 16.02 62.95 15.40 62.80C14.78 62.65 14.15 62.23 14.10 61.70C14.05 61.17 15.13 60.55 15.10 59.60C15.07 58.65 14.22 57.35 13.90 56.00C13.58 54.65 13.23 52.87 13.20 51.50C13.17 50.13 13.75 48.97 13.70 47.80C13.65 46.63 13.17 45.88 12.90 44.50C12.63 43.12 12.22 41.15 12.10 39.50C11.98 37.85 12.03 36.02 12.20 34.60C12.37 33.18 12.93 32.17 13.10 31.00C13.27 29.83 13.37 28.93 13.20 27.60C13.03 26.27 12.40 24.43 12.10 23.00C11.80 21.57 11.48 20.18 11.40 19.00C11.32 17.82 11.08 16.60 11.60 15.90C12.12 15.20 13.50 15.18 14.50 14.80C15.50 14.42 17.00 14.17 17.60 13.60C18.20 13.03 17.38 11.77 18.10 11.40C18.82 11.03 21.18 11.03 21.90 11.40Z"/>
  <path id="bp-armr" d="M27.20 15.30C27.53 14.70 29.40 15.42 30.20 15.90C31.00 16.38 31.60 17.18 32.00 18.20C32.40 19.22 32.43 20.70 32.60 22.00C32.77 23.30 32.85 24.77 33.00 26.00C33.15 27.23 33.32 28.15 33.50 29.40C33.68 30.65 33.98 32.17 34.10 33.50C34.22 34.83 34.13 36.28 34.20 37.40C34.27 38.52 34.55 39.30 34.50 40.20C34.45 41.10 34.25 42.28 33.90 42.80C33.55 43.32 32.80 43.57 32.40 43.30C32.00 43.03 31.67 42.02 31.50 41.20C31.33 40.38 31.53 39.57 31.40 38.40C31.27 37.23 30.97 35.60 30.70 34.20C30.43 32.80 30.05 31.27 29.80 30.00C29.55 28.73 29.38 27.80 29.20 26.60C29.02 25.40 28.87 23.98 28.70 22.80C28.53 21.62 28.45 20.75 28.20 19.50C27.95 18.25 26.87 15.90 27.20 15.30Z"/><path id="bp-arml" d="M12.80 15.30C12.47 14.70 10.60 15.42 9.80 15.90C9.00 16.38 8.40 17.18 8.00 18.20C7.60 19.22 7.57 20.70 7.40 22.00C7.23 23.30 7.15 24.77 7.00 26.00C6.85 27.23 6.68 28.15 6.50 29.40C6.32 30.65 6.02 32.17 5.90 33.50C5.78 34.83 5.87 36.28 5.80 37.40C5.73 38.52 5.45 39.30 5.50 40.20C5.55 41.10 5.75 42.28 6.10 42.80C6.45 43.32 7.20 43.57 7.60 43.30C8.00 43.03 8.33 42.02 8.50 41.20C8.67 40.38 8.47 39.57 8.60 38.40C8.73 37.23 9.03 35.60 9.30 34.20C9.57 32.80 9.95 31.27 10.20 30.00C10.45 28.73 10.62 27.80 10.80 26.60C10.98 25.40 11.13 23.98 11.30 22.80C11.47 21.62 11.55 20.75 11.80 19.50C12.05 18.25 13.13 15.90 12.80 15.30Z"/>
  <clipPath id="bc-body"><use href="#bp-body"/></clipPath>
  <clipPath id="bc-arms"><use href="#bp-armr"/><use href="#bp-arml"/></clipPath>
  <clipPath id="bc-all"><use href="#bp-body"/><use href="#bp-armr"/><use href="#bp-arml"/></clipPath>
</defs></svg>`;
document.body.insertAdjacentHTML("afterbegin", FIG_DEFS);
const FIG = `<circle cx="20" cy="6.6" r="4.4"/><use href="#bp-body"/><use href="#bp-armr"/><use href="#bp-arml"/>`;
// the lit area: shapes clipped to the outline, so they follow its curves
const HILITE = {
  "Chest": `<g clip-path="url(#bc-body)"><path d="M20.5 16.4 C23.5 15.2 27 15.6 28.8 17.5 L28 22.2 C25.5 23.8 22.4 23.6 20.5 22.6 Z"/><path d="M19.5 16.4 C16.5 15.2 13 15.6 11.2 17.5 L12 22.2 C14.5 23.8 17.6 23.6 19.5 22.6 Z"/></g>`,
  "Abs": `<g clip-path="url(#bc-body)"><rect x="16.6" y="24" width="3" height="2.8" rx="1"/><rect x="20.4" y="24" width="3" height="2.8" rx="1"/>
    <rect x="16.6" y="27.4" width="3" height="2.8" rx="1"/><rect x="20.4" y="27.4" width="3" height="2.8" rx="1"/>
    <rect x="16.8" y="30.8" width="2.8" height="3" rx="1"/><rect x="20.4" y="30.8" width="2.8" height="3" rx="1"/></g>`,
  "Upper Back": `<path clip-path="url(#bc-body)" d="M17 13.6 L23 13.6 L29 16.4 L28 23.6 C25 26.5 22.5 28.4 20 29.6 C17.5 28.4 15 26.5 12 23.6 L11 16.4 Z"/>`,
  "Lower Back": `<path clip-path="url(#bc-body)" d="M14 27.4 C16.5 29 18.3 30 20 30.8 C21.7 30 23.5 29 26 27.4 L27.5 35 L12.5 35 Z"/>`,
  "Shoulders": `<g clip-path="url(#bc-all)"><circle cx="30" cy="18.4" r="3.6"/><circle cx="10" cy="18.4" r="3.6"/></g>`,
  "Biceps": `<rect clip-path="url(#bc-arms)" x="0" y="19.6" width="40" height="8.6"/>`,
  "Triceps": `<rect clip-path="url(#bc-arms)" x="0" y="19.6" width="40" height="8.6"/>`,
  "Legs": `<rect clip-path="url(#bc-body)" x="0" y="35.6" width="40" height="30"/>`,
  "Full Body": FIG,
};
// back-view groups get a spine line so they read differently from the front ones (Biceps vs Triceps)
const BACK_VIEW = new Set(["Upper Back", "Lower Back", "Triceps"]);
function bodyIcon(group, size = 22) {
  const c = GROUP_COLOR[group] || "var(--mute)";
  const tile = svg => `<span class="bicon" style="width:${size}px;height:${size}px;--gc:${c}">${svg}</span>`;
  if (group === "Cardio") return tile(`<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="${c}" d="M10 17.5 C4 13 1.5 10 1.5 6.6 A4.2 4.2 0 0 1 10 4.6 A4.2 4.2 0 0 1 18.5 6.6 C18.5 10 16 13 10 17.5 Z"/><path d="M3 9.6 h4 l1.4 -2.6 l2.2 5 l1.6 -2.4 h4.8" fill="none" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/></svg>`);
  const back = BACK_VIEW.has(group) ? `<path d="M20 13.6 V34" stroke="var(--card)" stroke-width="1" stroke-linecap="round" opacity=".8"/>` : "";
  // legs show the whole figure; everything else is cropped to the upper body so the lit part is big enough to see
  const vb = group === "Legs" || group === "Full Body" ? "-11 1 62 63" : "2 1.5 36 36";
  return tile(`<svg viewBox="${vb}" aria-hidden="true"><g class="fig">${FIG}</g><g fill="${c}">${HILITE[group] || ""}</g>${back}</svg>`);
}
function groupOf(e) { const m = movement(e.movement_id); return m && META.groups.find(g => g.id === m.muscle_group_id)?.name; }
// "<icon> Biceps · also Forearms" under a move's name
function groupBadge(e) {
  const g = groupOf(e); if (!g) return "";
  const also = (movement(e.movement_id)?.secondary_groups || []).filter(x => x !== g);
  return `<span class="gbadge">${bodyIcon(g, 20)}<b style="color:${GROUP_COLOR[g] || "inherit"}">${esc(g)}</b>${also.length ? `<span class="mute small"> · also ${esc(also.join(", "))}</span>` : ""}</span>`;
}
function moveTags(e) { const q = equip(e); return (q ? `<span class="tag">${esc(q)}</span>` : "") + optTags(e.options); }
// body parts with something to log or look back on; one whose moves are all hidden and unused stays out of the way
function liveGroups() { return META.groups.filter(g => META.movements.some(m => m.muscle_group_id === g.id && (!m.hidden || m.times))); }
function movement(id) { return META.movements.find(m => m.id === id); }
function exercisesOf(mid) { return META.exercises.filter(x => x.movement_id === mid); }
function kindOf(e) { return e.kind || movement(e.movement_id)?.kind || "strength"; }
function mins(s) { return s == null ? "" : num(s / 60); }
// cardio time as minutes:seconds, e.g. 20:30
function mmss(s) { if (s == null || s === "") return ""; s = Math.round(Number(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
// a chart value as text (time metrics in m:ss)
function metricText(metric, v) { return metric === "duration_min" ? mmss(v * 60) : num(v); }

function setText(s, kind) {
  const bits = [];
  if (kind === "cardio") {
    if (s.duration_s) bits.push(`${mmss(s.duration_s)} min`);
    if (s.distance_mi) bits.push(`${num(s.distance_mi)} mi`);
    if (s.resistance != null) bits.push(`level ${num(s.resistance)}`);
    if (s.incline != null) bits.push(`incline ${num(s.incline)}`);
    if (s.calories) bits.push(`${num(s.calories)} cal`);
    if (s.avg_hr) bits.push(`${s.avg_hr} bpm`);
    if (s.spm) bits.push(`${s.spm} spm`);
    if (s.speed_mph) bits.push(`${num(s.speed_mph)} mph`);
    if (s.weight_lb) bits.push(`${num(s.weight_lb)} lb`);
    if (s.reps) bits.push(`× ${s.reps}`);
  } else if (kind === "timed") {
    if (s.duration_s) bits.push(`${s.duration_s} s`);
    if (s.weight_lb) bits.push(`+${num(s.weight_lb)} lb`);
  } else {
    const w = s.weight_lb != null ? (s.entered_unit === "kg" ? `${num(s.entered_weight)} kg <span class="mute small">(${num(s.weight_lb)} lb)</span>` : `${num(s.weight_lb)} lb`) : "";
    bits.push([w, s.reps != null ? `× ${s.reps}` : ""].filter(Boolean).join(" "));
    if (s.duration_s) bits.push(`${s.duration_s} s`);
  }
  return bits.join(" · ") || "—";
}
function shortDate(d) { const [y, m, dd] = d.split("-"); return `${+m}/${+dd}/${y.slice(2)}`; }
function shortSet(s, kind) {
  if (kind === "cardio") return [s.duration_s ? `${mmss(s.duration_s)}` : "", s.distance_mi ? `${num(s.distance_mi)} mi` : ""].filter(Boolean).join(" · ") || "—";
  if (kind === "timed") return `${s.duration_s ?? "—"} s${s.weight_lb ? ` +${num(s.weight_lb)}` : ""}`;
  const wt = s.entered_unit === "kg" ? `${num(s.entered_weight)}kg` : `${num(s.weight_lb)}`;
  return `${s.reps ?? "—"}×${wt}${s.warmup ? " w" : ""}`;
}
function setsLine(e) { return e.sets.map(s => setText(s, kindOf(e)).replace(/<[^>]+>/g, "")).join(",  "); }

// ------------------------------------------------------------ sheet (bottom panel with steps)
const sheet = { stack: [] };
function openSheet(title, render, opts = {}) { sheet.stack = []; $("#sheet").classList.toggle("dock", !!opts.dock); pushSheet(title, render); $("#sheet").hidden = false; }
function pushSheet(title, render) {
  const top = sheet.stack[sheet.stack.length - 1];
  if (top) top.scroll = $(".sheet-card").scrollTop;   // so Back returns to the same spot
  sheet.stack.push({ title, render }); drawSheet();
}
function drawSheet() {
  const top = sheet.stack[sheet.stack.length - 1];
  $("#sheet-title").textContent = top.title;
  $("#sheet-back").style.visibility = sheet.stack.length > 1 ? "visible" : "hidden";
  $("#sheet-actions").innerHTML = "";
  const body = $("#sheet-body"); body.innerHTML = "";
  const card = $(".sheet-card"), y = top.scroll || 0, done = top.render(body);
  card.scrollTop = y;
  if (y && done?.then) done.then(() => { if (sheet.stack[sheet.stack.length - 1] === top) card.scrollTop = y; });   // pages that load first
}
function closeSheet() {
  $("#sheet").hidden = true; sheet.stack = [];
  document.body.style.paddingBottom = ""; document.querySelectorAll(".set.editing").forEach(r => r.classList.remove("editing"));
}
$("#sheet-close").onclick = closeSheet;
$("#sheet-back").onclick = () => { if (sheet.stack.length > 1) { sheet.stack.pop(); drawSheet(); } };
$("#sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };

// ------------------------------------------------------------ router
// Redraw a page without jumping back to the top: hold the page's height while it rebuilds, then return to where it was.
async function keepScroll(draw) {
  const y = window.scrollY;
  view.style.minHeight = view.offsetHeight + "px";
  try { await draw(); } finally { view.style.minHeight = ""; window.scrollTo(0, y); }
}
let lastPage = null;
async function route() {
  const hash = location.hash.slice(1) || "/";
  const [, page, arg] = hash.split("/");
  // another group or move on the Charts page: stay where you were on the page
  if (page === "charts" && lastPage === "charts" && META) {
    closeSheet();
    try { await keepScroll(() => showCharts(arg ? decodeURIComponent(arg) : null)); }
    catch (e) { view.innerHTML = `<p style="color:var(--bad)">${esc(e.message)}</p>`; }
    return;
  }
  lastPage = page || "today";
  document.querySelectorAll("#tabs a").forEach(a => a.classList.toggle("on", a.dataset.tab === (page || "today") || (page === "workout" && a.dataset.tab === "history")));
  $("#sub").textContent = "";
  closeSheet();
  LAST_CACHE.clear();
  view.innerHTML = '<p class="mute">Loading…</p>';
  try {
    if (!META) META = await get("/api/meta");
    if (!page) await showToday();
    else if (page === "workout") await showWorkout(+arg);
    else if (page === "history") await showHistory();
    else if (page === "charts") await showCharts(arg ? decodeURIComponent(arg) : null);
    else if (page === "settings") await showSettings(arg);
  } catch (e) { view.innerHTML = `<p style="color:var(--bad)">${esc(e.message)}</p>`; }
}
window.addEventListener("hashchange", route);
async function refreshMeta() { META = await get("/api/meta"); }

// ------------------------------------------------------------ what's due (goals per body part, set in Settings)
const daysBetween = (a, b) => Math.round((Date.parse(b + "T12:00") - Date.parse(a + "T12:00")) / 864e5);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function dueStatus(g, t = today()) {
  if (!g.goal || !g.last) return null;
  const since = daysBetween(g.last, t), left = g.goal - since;
  return { since, left };
}
// Card at the top of Today: body parts at or past their goal, soonest-due first; tapping one adds a move for it.
// It's for picking what to do, so it folds to one line once the workout has a move. Show / Hide overrides that for the
// rest of the day (remembered on this device).
async function dueCard(w) {
  const [day, choice] = (localStorage.dueCard || "").split(" ");
  const open = day === today() ? choice === "show" : !w?.entries.length;
  const set = async (el, c) => { localStorage.dueCard = `${today()} ${c}`; el.replaceWith(await dueCard(w)); };
  const card = h(`<div class="card due"><div class="row"><b class="grow">Due</b><button class="ghost small duehide">Hide</button><a class="small" href="#/settings/goals">Goals ›</a></div><div class="duelist"></div></div>`);
  card.querySelector(".duehide").onclick = () => set(card, "hide");
  const list = card.querySelector(".duelist");
  const groups = await get("/api/due");
  if (!groups.some(g => g.goal)) return h(`<div hidden></div>`);   // no goals yet (a new log): nothing can be due
  const all = groups.map(g => ({ ...g, st: dueStatus(g) })).filter(g => g.st && g.st.since > 0);   // done today → not due
  const due = all.filter(g => g.st.left <= 0).sort((a, b) => a.st.left - b.st.left);
  const soon = all.filter(g => g.st.left === 1);
  if (!open) {
    const line = h(`<div class="row duehidden small mute"><span class="grow">${due.length ? `Due: ${esc(due.map(g => g.group).join(", "))}` : "Nothing else due"}</span><button class="ghost small">Show</button></div>`);
    line.querySelector("button").onclick = () => set(line, "show");
    return line;
  }
  for (const g of due) {
    const over = -g.st.left;
    const row = h(`<button class="duerow">${bodyIcon(g.group, 28)}<span class="grow"><span><b>${esc(g.group)}</b><span class="pill ${over ? "late" : ""}">${over ? `${plural(over, "day")} overdue` : "due today"}</span></span>
      <span class="small mute">${plural(g.st.since, "day")} ago · goal every ${plural(g.goal, "day")}</span>
      ${g.last_moves.length ? `<span class="small mute">Last time: ${esc(g.last_moves.slice(0, 4).join(", "))}</span>` : ""}</span><span class="mute">+</span></button>`);
    row.onclick = async () => {
      let wk = w;
      if (!wk) { wk = await api("POST", "/api/workout", {}); await showWorkout(wk.id, true); wk = await get(`/api/workout/${wk.id}`); }
      const gr = META.groups.find(x => x.id === g.group_id);
      openSheet(`Add ${gr.name} move`, body => pickMovement(body, gr, wk));
    };
    list.append(row);
  }
  if (!due.length) {
    const next = all.filter(g => g.st.left > 0).sort((a, b) => a.st.left - b.st.left)[0];
    list.append(h(`<div class="small mute">Nothing due.${next ? ` Next: ${esc(next.group)} in ${plural(next.st.left, "day")}.` : ""}</div>`));
  }
  if (soon.length) list.append(h(`<div class="small mute" style="margin-top:6px">Due tomorrow: ${esc(soon.map(g => g.group).join(", "))}</div>`));
  return card;
}

// ------------------------------------------------------------ today
async function showToday() {
  $("#title").textContent = "Today";
  const ws = await get("/api/workouts?limit=8");
  const mine = ws.find(w => w.date === today());   // imported or logged here
  if (mine) return showWorkout(mine.id, true);
  view.innerHTML = "";
  const start = h(`<div class="card"><p style="margin-top:0">No workout logged today.</p><button class="big">Start workout</button></div>`);
  start.querySelector("button").onclick = async () => { const w = await api("POST", "/api/workout", {}); await showWorkout(w.id, true); };
  view.append(...await topCards(), await dueCard(null), start);
  if (ws.length) view.append(h(`<h2>Recent</h2>`), workoutList(ws.slice(0, 6)));
}

// ------------------------------------------------------------ backup files, and the cards that ask for one
// The file holds the whole log and works in both versions of the app (server and phone-only).
async function saveFile(name, type, text) {   // false = the user closed the share sheet without saving
  const file = new File([text], name, { type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === "AbortError") return false; }   // anything else: download it instead
  }
  const a = h(`<a download="${esc(name)}"></a>`);
  a.href = URL.createObjectURL(file); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
async function saveBackup() {
  const log = await get("/api/export");
  if (!await saveFile(`workout-logs-backup-${today()}.json`, "application/json", JSON.stringify(log))) return false;
  await api("PUT", "/api/settings", { last_backup: today(), backup_later: "" });
  backupCheck = null; toast("Backup saved"); return true;
}
async function saveSpreadsheet() {
  const log = await get("/api/export"), by = (xs, id) => xs.find(x => x.id === id);
  // text that starts like a formula would be run by a spreadsheet, so it gets a leading '
  const cell = v => { let t = String(v ?? ""); if (typeof v === "string" && /^[=+\-@\t]/.test(t)) t = "'" + t; return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const rows = [["Date", "Time", "Body part", "Move", "Equipment", "Options", "Set", "Warm-up", "Weight (lb)", "Reps", "Duration (s)", "Distance (mi)", "Level", "Incline", "Calories", "Heart rate", "Workout notes"]];
  for (const w of log.workouts) for (const e of w.entries) {
    const x = by(log.exercises, e.exercise_id), m = by(log.movements, x.movement_id);
    e.sets.forEach((s, i) => rows.push([w.date, s.time, by(log.groups, m.muscle_group_id).name, x.display_name, equip(e), Object.entries(e.options).map(([k, v]) => `${k}: ${v}`).join("; "), i + 1, s.warmup ? "yes" : "",
      s.weight_lb, s.reps, s.duration_s, s.distance_mi, s.resistance, s.incline, s.calories, s.avg_hr, w.notes]));
  }
  await saveFile(`workout-logs-${today()}.csv`, "text/csv", "\ufeff" + rows.map(r => r.map(cell).join(",")).join("\r\n"));
}
const BACKUP_EVERY = 30;   // days
let backupCheck = null;    // today's answer, so logging a set doesn't ask again each time
async function backupIsDue() {
  if (backupCheck?.day === today()) return backupCheck.due;
  const [st, first, newest] = await Promise.all([get("/api/settings"), get("/api/first-date"), get("/api/workouts?limit=1")]);
  const since = st.last_backup || first.date;
  const due = !!newest.length && newest[0].date > (st.last_backup || "") && daysBetween(since, today()) >= BACKUP_EVERY && (!st.backup_later || today() >= st.backup_later);
  backupCheck = { day: today(), due, last: st.last_backup };
  return due;
}
async function backupCard() {
  if (!await backupIsDue()) return null;
  const last = backupCheck.last;
  const c = h(`<div class="card"><b>Time to save a backup</b><p class="small mute" style="margin:4px 0 10px">${last ? `Your last one was on ${esc(nice(last))}.` : "You haven't saved one yet."}
    ${window.WL_LOCAL ? "Your workouts are only on this device, so keep a copy somewhere else, such as iCloud Drive." : "Keep a copy somewhere other than the computer that runs this app."}</p>
    <div class="row"><button class="big grow" data-a="save">Save backup</button><button class="ghost" data-a="later">Later</button></div></div>`);
  c.querySelector('[data-a="save"]').onclick = async () => { try { if (await saveBackup()) c.remove(); } catch (e) { toast(e.message, 4000); } };
  c.querySelector('[data-a="later"]').onclick = async () => {
    const d = new Date(); d.setDate(d.getDate() + 7);
    await api("PUT", "/api/settings", { backup_later: ymd(d) }); backupCheck = null; c.remove(); toast("You'll be reminded in a week");
  };
  return c;
}
// On an iPhone, Safari and the Home Screen app keep separate logs, so ask for the Home Screen before anything is logged.
function installCard() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!window.WL_LOCAL || !ios || navigator.standalone || localStorage.installLater) return null;
  const c = h(`<div class="card"><b>First, add this to your Home Screen</b>
    <ol class="steps"><li>Tap <b>Share</b> in Safari (it may be under <b>•••</b>).</li><li>Choose <b>Add to Home Screen</b>.</li><li>Open it from the new icon, and log there.</li></ol>
    <p class="small mute" style="margin:0 0 8px">Workouts logged here in Safari won't show up in the Home Screen app.</p><button class="ghost small">Use it in Safari anyway</button></div>`);
  c.querySelector("button").onclick = () => { localStorage.installLater = "1"; c.remove(); };
  return c;
}
async function topCards() { return [installCard(), await backupCard()].filter(Boolean); }

async function showBackup() {
  const st = await get("/api/settings");
  settingsPage("Backup", window.WL_LOCAL
    ? `Your workouts are saved only on this device. ${navigator.standalone || matchMedia("(display-mode: standalone)").matches ? "Removing this app from your Home Screen deletes them, even if you add it again." : "Clearing this website's data in your browser deletes them."} A backup file is the only way to get them back.`
    : "The computer that runs this app saves its own backups each time the app starts. A backup file you keep somewhere else also covers losing the computer.");
  const save = h(`<div class="card"><b>Save a backup</b><p class="small mute" style="margin:4px 0 10px">${st.last_backup ? `Last saved ${esc(nice(st.last_backup))}.` : "Not saved yet."} You'll be reminded once a month.</p>
    <button class="big">Save backup</button><p style="margin:10px 0 0;text-align:center"><button class="ghost small">Save as a spreadsheet (CSV)</button></p>
    <p class="small mute" style="margin:6px 0 0">The spreadsheet is for reading. Only the backup file can be restored.</p></div>`);
  const [go, csv] = save.querySelectorAll("button");
  go.onclick = async () => { try { if (await saveBackup()) showBackup(); } catch (e) { toast(e.message, 4000); } };
  csv.onclick = () => saveSpreadsheet().catch(e => toast(e.message, 4000));
  const back = h(`<div class="card"><b>Restore a backup</b><p class="small mute" style="margin:4px 0 10px">Replaces everything in this app with what's in the file.</p><button class="soft" style="width:100%">Choose a backup file</button><input type="file" accept=".json,application/json" hidden></div>`);
  const pick = back.querySelector("input");
  back.querySelector("button").onclick = () => pick.click();
  pick.onchange = async () => {
    const f = pick.files[0]; pick.value = "";
    if (!f) return;
    let log;
    try { log = JSON.parse(await f.text()); if (log.app !== "workout-logs" || !Array.isArray(log.workouts)) throw 0; }
    catch (e) { return toast("That isn't a Workout Logs backup", 4000); }
    const dates = log.workouts.map(w => String(w.date)).sort(), now = (await get("/api/export")).workouts.length;
    openSheet("Restore this backup?", body => {
      body.append(h(`<div class="card"><p style="margin-top:0"><b>In the file:</b> ${plural(dates.length, "workout")}${dates.length ? `, ${esc(nice(dates[0]))} to ${esc(nice(dates[dates.length - 1]))}` : ""}.</p>
        <p style="margin-bottom:0"><b>In the app now:</b> ${plural(now, "workout")}. ${now ? "They'll be replaced, not combined." : ""}</p></div>`));
      const keep = h(`<button class="big">Keep what I have</button>`), yes = h(`<p style="text-align:center;margin-top:24px"><button class="${now ? "danger" : "soft"}">Yes, restore the backup</button></p>`);
      keep.onclick = closeSheet;
      yes.querySelector("button").onclick = async () => {
        try { await api("POST", "/api/import", log); } catch (e) { return toast(`Nothing was changed: ${e.message.replace(/^ValueError: /, "")}`, 5000); }
        const redraw = async () => { backupCheck = null; chartState.gap = null; chartState.movement = chartState.group = null; await refreshMeta(); };
        closeSheet(); await redraw(); location.hash = "#/history";
        if (window.WL_LOCAL && now) actionToast("Backup restored", "Undo", async () => { await api("POST", "/api/undo-import"); await redraw(); await route(); toast("Back to what you had"); });
        else toast("Backup restored");
      };
      body.append(keep, yes);
    });
  };
  view.append(save, back);
}

function confirmDeleteWorkout(w) {
  const nSets = w.entries.reduce((a, e) => a + e.sets.length, 0);
  openSheet("Delete workout?", body => {
    body.append(h(`<div class="card"><p style="margin-top:0"><b>Are you sure?</b> This deletes the whole workout, not just one move:</p>
      <p class="mute" style="margin-bottom:0">${esc(nice(w.date))}${w.title ? ` · ${esc(w.title)}` : ""}<br>${w.entries.length} move${w.entries.length === 1 ? "" : "s"} · ${nSets} set${nSets === 1 ? "" : "s"}</p></div>`));
    const keep = h(`<button class="big">Keep workout</button>`);
    keep.onclick = closeSheet;
    const go = h(`<p style="text-align:center;margin-top:28px"><button class="danger">Yes, delete this workout</button></p>`);
    go.querySelector("button").onclick = async () => {
      const r = await api("DELETE", `/api/workout/${w.id}`);
      closeSheet(); location.hash = "#/history";
      undoToast(`Deleted the workout on ${nice(w.date)}`, async () => {
        const back = await api("POST", "/api/restore", { trash_id: r.trash_id });
        location.hash = `#/workout/${back.id}`;
      });
    };
    body.append(keep, go);
  });
}

function actionToast(msg, label, act, ms = 10000) {
  const t = h(`<div class="toast undo"><span>${esc(msg)}</span><button>${esc(label)}</button></div>`);
  const gone = setTimeout(() => t.remove(), ms);
  t.querySelector("button").onclick = async () => { clearTimeout(gone); t.remove(); try { await act(); } catch (e) { toast(e.message, 4000); } };
  document.body.append(t);
}
function undoToast(msg, undo) { actionToast(msg, "Undo", async () => { await undo(); toast("Workout restored"); }); }

function workoutList(ws) {
  const box = h(`<div class="list"></div>`);
  for (const w of ws) {
    box.append(h(`<a class="card" href="#/workout/${w.id}"><div class="wtitle">${esc(w.title || "No moves yet")}</div>
      <div class="row small mute"><span class="grow">${esc(nice(w.date))}</span><span>${w.moves} moves · ${w.sets} sets</span></div>${w.badges?.length || w.records ? `<div class="bdgs">${badgeHtml(w.badges)}${w.records ? `<span class="bdg bdg-rec" data-detail="${w.records} new record${w.records > 1 ? "s" : ""} or milestone${w.records > 1 ? "s" : ""} on moves in this workout">🏅 ${w.records} record${w.records > 1 ? "s" : ""}</span>` : ""}</div>` : ""}${w.notes ? `<div class="small mute note">${esc(w.notes)}</div>` : ""}<div class="mlist">${(w.items || []).slice(0, 8).map(x => `<span>${bodyIcon(x.grp, 16)}${esc(x.name)}</span>`).join("")}${(w.items || []).length > 8 ? `<span class="mute">+${w.items.length - 8} more</span>` : ""}</div></a>`));
  }
  return box;
}

// ------------------------------------------------------------ one workout
// opts.anchor = entry id: after a save, keep that move's card where it was on screen (or bring a new move into view),
// instead of the page jumping back to the top.
async function showWorkout(id, isToday, opts = {}) {
  const oldCard = opts.anchor && view.querySelector(`[data-entry="${opts.anchor}"]`);
  const oldTop = oldCard ? oldCard.getBoundingClientRect().top : null;
  const oldY = window.scrollY;
  const w = await get(`/api/workout/${id}`);
  const keys = [...w.badges.map(b => [`w:${b.k}`, b]), ...w.entries.flatMap(e => [...e.badges.map(b => [`e${e.id}:${b.k}`, b]),
    ...e.sets.flatMap(st => st.badges.map(b => [`s${st.id}:${b.k}`, b]))])];
  const fresh = seenBadges[id] ? keys.filter(([k]) => !seenBadges[id].has(k)) : [];
  seenBadges[id] = new Set(keys.map(([k]) => k));
  if (fresh.length) toast(`${BADGE_ICON[fresh[0][1].k] || "🏅"} ${fresh[0][1].label}! ${fresh[0][1].detail}`, 3500);
  $("#title").textContent = isToday ? "Today" : nice(w.date);
  $("#sub").textContent = "";   // the title (main muscle groups of the moves logged) is in the card below, where it can wrap
  const nodes = [];
  const head = h(`<div class="card"><div class="row"><b class="grow">${esc(w.title || "No moves yet")}</b><input type="date" style="width:auto" value="${w.date}"></div>${w.badges.length ? `<div class="bdgs">${badgeHtml(w.badges)}</div>` : ""}</div>`);
  const dateIn = head.querySelector("input");
  dateIn.onchange = () => api("PUT", `/api/workout/${id}`, { date: dateIn.value }).then(() => toast("Date changed"));
  if (isToday && w.date === today()) nodes.push(...await topCards(), await dueCard(w));
  nodes.push(head);
  for (const e of w.entries) nodes.push(moveCard(e, w));
  const add = h(`<button class="big">+ Add move</button>`);
  add.onclick = () => addMove(w);
  nodes.push(add, workoutNotes(w));
  const del = h(`<p class="delworkout"><button class="danger">Delete this workout</button></p>`);
  del.querySelector("button").onclick = () => confirmDeleteWorkout(w);
  nodes.push(del);
  view.replaceChildren(...nodes);   // swap in one go, so the page never collapses to empty in between
  const touched = opts.anchor && w.entries.find(x => x.id === opts.anchor);
  if (touched) makeChartActive(touched);
  if (opts.anchor || opts.keep) {
    const card = opts.anchor && view.querySelector(`[data-entry="${opts.anchor}"]`);
    if (card && oldTop != null) window.scrollBy(0, card.getBoundingClientRect().top - oldTop);
    else if (card) window.scrollBy(0, card.getBoundingClientRect().top - $("header").offsetHeight - 8);   // a new move: show it under the header
    else window.scrollTo(0, oldY);
  }
  return w;
}

// notes sit after the moves: a "+ Add notes" button until there are some, then a box that grows with the text
function workoutNotes(w) {
  const box = h(`<div class="wnotes"></div>`);
  const edit = focus => {
    const t = h(`<textarea rows="2" placeholder="Notes for this workout" aria-label="Notes for this workout">${esc(w.notes || "")}</textarea>`);
    const fit = () => { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; };
    t.oninput = fit;
    t.onchange = () => api("PUT", `/api/workout/${w.id}`, { notes: t.value.trim() }).then(() => { w.notes = t.value.trim(); toast("Notes saved"); }, e => toast(`Notes not saved: ${e.message}`, 4000));
    box.replaceChildren(h(`<div class="sec-label">Notes</div>`), t);
    if (focus) t.focus();
    requestAnimationFrame(fit);   // once it's on the page and has a width
  };
  if (w.notes) edit(false);
  else { const b = h(`<button class="soft">+ Add notes</button>`); b.onclick = () => edit(true); box.append(b); }
  return box;
}

// calendar → this move's past sessions; line chart → straight to its chart
const HIST_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2"/></svg>`;
const CHART_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v16h16"/><path d="M7.5 15l3.5-4 3 2.5 5-6"/></svg>`;
// the move the Charts tab opens on: whichever move was last tapped or logged in Today or History
function makeChartActive(e) {
  chartState.movement = e.movement_id;
  chartState.group = movement(e.movement_id).muscle_group_id;
  chartState.focus = { movement: e.movement_id, key: setupKey(e) };   // its setup is drawn first
}
const LAST_CACHE = new Map();   // /api/last answers for the workout on screen; cleared when navigating
function moveCard(e, w) {
  const kind = kindOf(e);
  const card = h(`<div class="card move" data-entry="${e.id}"><div class="row"><h3 class="grow">${esc(e.display_name)}</h3><button class="iconbtn hist" aria-label="${esc(e.display_name)} history" title="History">${HIST_ICON}</button><button class="iconbtn chart" aria-label="${esc(e.display_name)} chart" title="Chart">${CHART_ICON}</button></div>
    <div>${groupBadge(e)}${e.badges?.length ? ` <span class="bdgs">${badgeHtml(e.badges)}</span>` : ""}</div><div>${moveTags(e)}</div><div class="sets"></div><button class="soft addset">+ Add set</button><div class="last"></div></div>`);
  e._card = card;
  const grp = movement(e.movement_id)?.muscle_group;   // set-number circles take the body part's color
  if (GROUP_COLOR[grp]) { card.style.setProperty("--gc", GROUP_COLOR[grp]); card.classList.add(["Shoulders", "Abs"].includes(grp) ? "gc-light" : "gc-deep"); }
  card.addEventListener("click", () => makeChartActive(e), true);   // any tap on the card, before its own handlers
  const sets = card.querySelector(".sets");
  e.sets.forEach((s, i) => {
    const row = h(`<div class="set"><span class="n">${i + 1}</span><span class="grow">${setText(s, kind)}${s.warmup ? ' <span class="w">warm-up</span>' : ""}${s.badges?.length ? `<br>${badgeHtml(s.badges)}` : ""}</span><span class="prior"></span></div>`);
    row.onclick = () => setSheet(e, w, s);
    sets.append(row);
  });
  card.querySelector(".addset").onclick = () => setSheet(e, w);
  card.querySelector(".hist").onclick = () => moveHistory(e, w);
  card.querySelector(".chart").onclick = () => { location.hash = `#/charts/${e.movement_id}`; };   // already made active above
  const q = new URLSearchParams({ exercise_id: e.exercise_id, implement: e.implement, brand: e.brand, model: e.model, options: JSON.stringify(e.options), before_workout: w.id });
  // last-time numbers are cached so a re-render after a save draws them at once (no jump while they load)
  const lastUrl = `/api/last?${q}`;
  const fill = r => {
    e.lastTime = r;
    const l = r.same, recent = r.recent || [];
    // beside each set: that set number from the last 3 times with this setup
    const priorHtml = i => recent.map(p => { const x = p.sets[i]; return `<div>${shortDate(p.date)} ${x ? shortSet(x, kind) : "—"}</div>`; }).join("");
    sets.querySelectorAll(".set").forEach((row, i) => { row.querySelector(".prior").innerHTML = priorHtml(i); });
    // today: sets you did last time but not yet now, ready to log
    if (w.date === today() && l) for (let i = e.sets.length; i < l.sets.length; i++) {
      const row = h(`<div class="set todo"><span class="n">${i + 1}</span><span class="grow mute">${i === e.sets.length ? "next" : ""}</span><span class="prior">${priorHtml(i)}</span></div>`);
      row.onclick = () => setSheet(e, w);
      sets.append(row);
    }
    if (l) card.querySelector(".last").textContent = "";
    else if (r.any) card.querySelector(".last").textContent = `First time with this setup. Last ${r.any.display_name} (${equip(r.any) || "—"}, ${nice(r.any.date)}): ${setsLine(r.any)}`;
    else card.querySelector(".last").textContent = "First time.";
  };
  if (LAST_CACHE.has(lastUrl)) fill(LAST_CACHE.get(lastUrl));
  else get(lastUrl).then(r => { LAST_CACHE.set(lastUrl, r); fill(r); });
  if (!e.sets.length) {
    const rm = h(`<button class="danger small">Remove move</button>`);
    rm.onclick = async () => { await api("DELETE", `/api/entry/${e.id}`); showWorkout(w.id, w.date === today(), { keep: true }); };
    card.append(rm);
  }
  return card;
}

// ------------------------------------------------------------ one move's history
const sameSetup = (a, b) => a.exercise_id === b.exercise_id && a.implement === b.implement && a.brand === b.brand
  && a.model === b.model && JSON.stringify(a.options) === JSON.stringify(b.options);

function bestOf(entries, kind) {
  let best = null;
  for (const e of entries) for (const s of e.sets) {
    if (s.warmup) continue;
    const score = kind === "cardio" ? (s.distance_mi || 0) : kind === "timed" ? (s.duration_s || 0) : (s.weight_lb || 0) * (1 + (s.reps || 0) / 30);
    if (score && (!best || score > best.score)) best = { score, s, e };
  }
  return best;
}

async function moveHistory(cur, w) {
  const mid = cur.movement_id;
  const all = await get(`/api/move-history?movement_id=${mid}`);
  let scope = localStorage.histScope || "all";
  openSheet(`${cur.display_name} history`, body => {
    const draw = () => {
      body.innerHTML = "";
      body.append(h(`<div class="desc">${esc(cur.display_name)} ${moveTags(cur)}<div>${groupBadge(cur)}</div></div>`));
      const sc = h(`<div class="chips"><button class="chip sm" data-s="setup">This setup</button><button class="chip sm" data-s="all">All setups of ${esc(movement(mid).name)}</button></div>`);
      sc.querySelectorAll("[data-s]").forEach(b => { b.classList.toggle("on", b.dataset.s === scope); b.onclick = () => { scope = localStorage.histScope = b.dataset.s; draw(); }; });
      body.append(sc);
      const list = scope === "setup" ? all.filter(e => sameSetup(e, cur)) : all;
      const kind = kindOf(cur);
      const best = bestOf(list, kind);
      const first = list[list.length - 1];
      body.append(h(`<div class="card small"><div>${list.length} times${first ? ` since ${esc(nice(first.date))}` : ""}</div>
        ${best ? `<div>Best: <b>${setText(best.s, kind)}</b> on ${esc(nice(best.e.date))}${scope === "all" ? ` (${esc(setupText(best.e) || "—")})` : ""}</div>` : ""}
        <div style="margin-top:6px"><a href="#/charts/${mid}">Open the ${esc(movement(mid).name)} chart ›</a> <button class="ghost linkbtn">Edit this move</button></div></div>`));
      body.querySelector(".linkbtn").onclick = () => editMovement(movement(mid), () => { closeSheet(); showWorkout(w.id, w.date === today(), { keep: true }); }, { nested: true });
      for (const e of list) {
        const here = e.workout_id === w.id;
        const row = h(`<a class="card" href="#/workout/${e.workout_id}" style="display:block;color:inherit;text-decoration:none;${here ? "border-color:var(--acc)" : ""}">
          <div class="row"><b class="grow">${esc(nice(e.date))}${here ? ' <span class="tag">this workout</span>' : ""}</b><span class="mute small">${e.sets.length} sets</span></div>
          ${scope === "all" ? `<div class="mute small">${esc(e.display_name)} · ${esc(setupText(e) || "—")}</div>` : ""}
          <div class="small">${e.sets.map(s => (s.warmup ? "(w) " : "") + setText(s, kindOf(e)).replace(/<[^>]+>/g, "")).join(",  ") || "—"}</div></a>`);
        row.onclick = ev => { ev.preventDefault(); pushSheet(nice(e.date), b2 => workoutPeek(b2, e.workout_id, e.id)); };
        body.append(row);
      }
      if (all.length >= 400) body.append(h(`<p class="mute small">Showing the newest 400.</p>`));
    };
    draw();
  });
}

// a past workout inside the sheet, so Back returns to the list where you were
async function workoutPeek(body, wid, focusEntry) {
  const w = await get(`/api/workout/${wid}`);
  body.append(h(`<div class="desc"><b>${esc(w.title || "Workout")}</b> · ${esc(nice(w.date))}${w.notes ? `<div class="mute small note">${esc(w.notes)}</div>` : ""}</div>`));
  for (const e of w.entries) {
    body.append(h(`<div class="card" style="${e.id === focusEntry ? "border-color:var(--acc)" : ""}">
      <div class="row"><b class="grow">${esc(e.display_name)}</b><span class="mute small">${e.sets.length} sets</span></div>
      <div class="mute small">${esc(setupText(e) || "—")}</div>
      <div class="small">${e.sets.map(s => (s.warmup ? "(w) " : "") + setText(s, kindOf(e)).replace(/<[^>]+>/g, "")).join(",  ") || "—"}</div></div>`));
  }
  const open = h(`<p style="text-align:center"><a href="#/workout/${wid}">Open this workout ›</a></p>`);
  open.querySelector("a").onclick = () => closeSheet();
  body.append(open);
}

// ------------------------------------------------------------ set entry
// Spinning wheels (native momentum scrolling with snap): flick to spin, tap to stop, drag slowly for fine moves.
// A hidden input holds the value; it keeps the original value until a wheel is actually moved.
const IT = 40; // px per wheel item
const DECS = { q: [0, 0.25, 0.5, 0.75], tenth: [...Array(10).keys()].map(i => i / 10), hund: [...Array(100).keys()].map(i => i / 100) };
const decLabel = (v, kind) => kind === "hund" ? "." + String(Math.round(v * 100)).padStart(2, "0") : kind === "q" ? "." + String(Math.round(v * 100)).padStart(2, "0") : "." + Math.round(v * 10);
function range(min, max, step = 1, blank = false) { const out = blank ? [""] : []; for (let i = 0; min + i * step <= max + 1e-9; i++) out.push(+(min + i * step).toFixed(2)); return out; }
// where a value sits on an int column (+ optional fraction column)
function wheelPos(value, { min = 0, step = 1, dec = "", blank = false } = {}) {
  if ((value === "" || value == null) && blank) return [0, 0];
  const v = Number(value) || 0, off = blank ? 1 : 0;
  if (!dec) return [Math.max(0, Math.round((v - min) / step)) + off, 0];
  const unit = DECS[dec][1]; let whole = Math.floor(v), part = Math.round((v - whole) / unit);
  if (part >= DECS[dec].length) { whole += 1; part = 0; }
  return [Math.max(0, Math.round((whole - min) / step)) + off, part];
}
// one spinning column; .live/.touched only once the user handles it
function makeCol(vals, fmt, idx0, cls = "") {
  const el = h(`<div class="wheel ${cls}"><div class="pad"></div>${vals.map(v => `<div class="it">${fmt(v)}</div>`).join("")}<div class="pad"></div></div>`);
  const items = el.querySelectorAll(".it");
  idx0 = Math.max(0, Math.min(vals.length - 1, idx0));
  const col = { el, idx: idx0, touched: false, onchange: null, value: () => vals[col.idx], place: () => { el.scrollTop = idx0 * IT; } };
  items[idx0].classList.add("on");
  spin(el);
  let raf = 0;
  el.addEventListener("scroll", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const i = Math.max(0, Math.min(vals.length - 1, Math.round(el.scrollTop / IT)));
      if (i !== col.idx) { items[col.idx].classList.remove("on"); items[i].classList.add("on"); col.idx = i; if (col.touched) col.onchange?.(); }
    });
  }, { passive: true });
  ["pointerdown", "wheel"].forEach(t => el.addEventListener(t, () => { col.touched = true; }, { passive: true }));
  return col;
}
// a row of columns and labels sharing one highlight bar; parts: col objects or label strings
function wheelRow(parts) {
  const row = h(`<div class="wheelrow"></div>`);
  for (const p of parts) row.append(typeof p === "string" ? h(`<span class="wl">${p}</span>`) : p.el);
  requestAnimationFrame(() => parts.forEach(p => p.place?.()));
  return row;
}
// int (+ fraction) columns for one number; get() gives the number ("" for not recorded), or the original if untouched
function numberCols(value, opts) {
  const { min = 0, max = 100, step = 1, dec = "", blank = false } = opts;
  const [ii, di] = wheelPos(value, opts);
  const ci = makeCol(range(min, max, step, blank), v => v === "" ? "—" : v, ii, "int");
  const cd = dec ? makeCol(DECS[dec], v => decLabel(v, dec), di, "frac") : null;
  const cols = cd ? [ci, cd] : [ci];
  return {
    cols,
    touched: () => cols.some(c => c.touched),
    get: () => { if (!cols.some(c => c.touched)) return value ?? ""; const a = ci.value(); return a === "" ? "" : num(a + (cd ? cd.value() : 0)); },
    onchange: f => cols.forEach(c => c.onchange = f),
  };
}

// Wheel physics: drag follows the finger 1:1 (fine control); a flick keeps spinning with a boosted
// speed and slow decay; repeated flicks the same way add up; a tap stops it; it always settles on a number.
const SPIN_GAIN = 3, SPIN_FRICTION = 0.965; // per 16 ms frame
function spin(c) {
  let anim = 0, v = 0, drag = null;
  const maxPos = () => c.scrollHeight - c.clientHeight;
  const clamp = p => Math.max(0, Math.min(maxPos(), p));
  const stop = () => { cancelAnimationFrame(anim); anim = 0; };
  const settle = (target = Math.round(c.scrollTop / IT) * IT) => {
    stop(); target = clamp(target); const from = c.scrollTop, t0 = performance.now(), dur = 160;
    const f = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3; c.scrollTop = from + (target - from) * e; if (k < 1) anim = requestAnimationFrame(f); else anim = 0; };
    anim = requestAnimationFrame(f);
  };
  const coast = () => {
    stop(); let last = performance.now();
    const f = now => {
      const dt = Math.min(40, now - last); last = now;
      const p = c.scrollTop + v * dt; c.scrollTop = clamp(p);
      v *= SPIN_FRICTION ** (dt / 16);
      if (p <= 0 || p >= maxPos() || Math.abs(v) < 0.08) { v = 0; settle(); } else anim = requestAnimationFrame(f);
    };
    anim = requestAnimationFrame(f);
  };
  c.addEventListener("pointerdown", ev => {
    const wasV = anim ? v : 0; stop();
    drag = { y: ev.clientY, pos: c.scrollTop, moved: false, wasV, wasMoving: Math.abs(wasV) > 0.05, pts: [[performance.now(), ev.clientY]], target: ev.target };
    try { c.setPointerCapture(ev.pointerId); } catch {}
  });
  c.addEventListener("pointermove", ev => {
    if (!drag) return;
    const dy = drag.y - ev.clientY;
    if (Math.abs(dy) > 4) drag.moved = true;
    c.scrollTop = clamp(drag.pos + dy);
    const now = performance.now(); drag.pts.push([now, ev.clientY]);
    while (drag.pts.length > 2 && now - drag.pts[0][0] > 90) drag.pts.shift();
  });
  const up = ev => {
    if (!drag) return; const d = drag; drag = null;
    if (!d.moved) {
      if (d.wasMoving) return settle(); // tap while spinning: stop here
      const it = d.target.closest?.(".it"); // tap a number: go to it
      return settle(it ? [...c.querySelectorAll(".it")].indexOf(it) * IT : undefined);
    }
    const [t0, y0] = d.pts[0], dt = performance.now() - t0;
    const vel = dt > 0 ? (y0 - ev.clientY) / dt : 0; // px/ms, positive = towards higher numbers
    if (Math.abs(vel) < 0.25 || performance.now() - d.pts[d.pts.length - 1][0] > 80) return settle();
    v = vel * SPIN_GAIN + (Math.sign(d.wasV) === Math.sign(vel) ? d.wasV : 0);
    coast();
  };
  c.addEventListener("pointerup", up);
  c.addEventListener("pointercancel", up);
  let wt = 0;
  c.addEventListener("wheel", ev => { ev.preventDefault(); stop(); c.scrollTop = clamp(c.scrollTop + ev.deltaY); clearTimeout(wt); wt = setTimeout(() => settle(), 120); }, { passive: false });
}

const TRASH = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
const CARDIO_FIELDS = [
  { k: "duration_s", label: "Time", unit: "", max: 240, time: true },
  { k: "distance_mi", label: "Distance", unit: "mi", max: 40, dec: "hund" },
  { k: "resistance", label: "Level", unit: "", max: 40 },
  { k: "incline", label: "Incline", unit: "", max: 30, step: 0.5 },
  { k: "calories", label: "Calories", unit: "cal", max: 2500 },
  { k: "avg_hr", label: "Heart rate", unit: "bpm", min: 40, max: 220 },
  { k: "spm", label: "Steps/min", unit: "spm", max: 250 },
  { k: "speed_mph", label: "Speed", unit: "mph", max: 20, dec: "tenth" },
];

// Set editor: docked at the bottom so the move's sets (with the last 3 times) stay in view above it.
function setSheet(e, w, existing) {
  const kind = kindOf(e);
  const n = existing ? e.sets.indexOf(existing) : e.sets.length;
  const recent = e.lastTime?.recent || [];
  const ref = existing ? null : recent[0]?.sets[n];   // GymBook style: start from the same set number last time
  const prev = existing || ref || e.sets[e.sets.length - 1] || (e.lastTime?.same?.sets || []).find(s => !s.warmup) || {};
  let collect;
  openSheet(existing ? `Edit set ${n + 1}` : `Set ${n + 1}`, body => {
    const form = h(`<div class="setform"></div>`);
    if (kind === "cardio") {
      const vals = {
        duration_s: prev.duration_s ?? "", resistance: num(prev.resistance), incline: num(prev.incline),
        ...Object.fromEntries(["distance_mi", "calories", "avg_hr", "spm", "speed_mph"].map(k => [k, existing ? num(existing[k]) : ""])),
      };
      const tiles = h(`<div class="tiles"></div>`), spot = h(`<div></div>`);
      let cur = null;
      const show = f => {
        cur = f;
        tiles.querySelectorAll(".tile").forEach(t => t.classList.toggle("on", t.dataset.k === f.k));
        if (f.time) {   // minutes + seconds columns
          const v = vals[f.k], blankNow = v === "" || v == null;
          const cm = makeCol(range(0, f.max, 1, true), x => x === "" ? "—" : x, blankNow ? 0 : Math.floor(v / 60) + 1, "int");
          const cs = makeCol(range(0, 59), x => String(x).padStart(2, "0"), blankNow ? 0 : Math.round(v) % 60, "int");
          const upd = () => { vals[f.k] = cm.value() === "" ? "" : cm.value() * 60 + cs.value(); drawTiles(); };
          cm.onchange = cs.onchange = upd;
          spot.replaceChildren(wheelRow([cm, "min", cs, "sec"]));
          return;
        }
        const nc = numberCols(vals[f.k], { ...f, blank: true });
        nc.onchange(() => { vals[f.k] = nc.get(); drawTiles(); });
        spot.replaceChildren(wheelRow([...nc.cols, f.unit || " "]));
      };
      const drawTiles = () => {
        tiles.innerHTML = "";
        for (const f of CARDIO_FIELDS) {
          const t = h(`<button type="button" class="tile ${cur === f ? "on" : ""}" data-k="${f.k}"><span>${f.label}</span><b>${vals[f.k] === "" ? "—" : f.time ? mmss(vals[f.k]) : esc(vals[f.k]) + (f.unit ? ` <small>${f.unit}</small>` : "")}</b></button>`);
          t.onclick = () => show(f);
          tiles.append(t);
        }
      };
      drawTiles(); form.append(tiles, spot); show(CARDIO_FIELDS[0]);
      collect = () => {
        const out = { duration_s: vals.duration_s === "" ? null : Math.round(Number(vals.duration_s)) };
        for (const f of CARDIO_FIELDS.slice(1)) out[f.k] = vals[f.k];
        return out;
      };
    } else if (kind === "timed") {
      const secs = numberCols(prev.duration_s ?? 30, { max: 600, step: 5 });
      const add = numberCols(num(prev.weight_lb) || 0, { max: 300, dec: "q" });
      form.append(wheelRow([...secs.cols, "sec  +", ...add.cols, "lb"]));
      collect = () => ({ duration_s: secs.get(), entered_weight: add.get(), entered_unit: "lb" });
    } else {
      const unit0 = existing?.entered_unit || "lb";
      const w0 = existing ? (unit0 === "kg" ? existing.entered_weight : existing.weight_lb) : prev.weight_lb;
      const reps = numberCols(prev.reps ?? 10, { max: 100 });
      const wt = numberCols(num(w0) || 0, { max: 1000, dec: "q" });
      const unit = makeCol(["lb", "kg"], v => v, unit0 === "kg" ? 1 : 0, "unit");
      form.append(wheelRow([...reps.cols, "×", ...wt.cols, unit]));
      collect = () => ({ entered_weight: wt.get(), entered_unit: unit.value(), reps: reps.get() });
    }
    // warm-ups only at the start: set 1, or right after another warm-up; and a warm-up can only be
    // un-marked if no warm-up follows it
    const prevWarm = n === 0 || !!e.sets[n - 1]?.warmup;
    const nextWarm = !!(existing && e.sets[n + 1]?.warmup);
    const warm = existing ? !!existing.warmup : !!ref?.warmup && prevWarm;
    const locked = warm ? nextWarm : !prevWarm;
    form.append(h(`<div class="row extra"><button type="button" class="chip ${warm ? "on" : ""}" data-warm ${locked ? "disabled" : ""}>Warm-up</button><input data-k="notes" class="grow" placeholder="Notes" value="${esc(existing?.notes || "")}"></div>`));
    if (locked) form.append(h(`<p class="small mute" style="margin:4px 0 0">${warm ? `Set ${n + 2} is also a warm-up; un-mark that one first.` : "Only the first sets of a move can be warm-ups."}</p>`));
    const wb = form.querySelector("[data-warm]"); wb.onclick = () => wb.classList.toggle("on");
    body.append(form);
    // header actions: trash (when editing) and a check to save
    const acts = $("#sheet-actions");
    if (existing) {
      const del = h(`<button class="ghost icon danger" aria-label="Delete set">${TRASH}</button>`);
      del.onclick = async () => { if (!confirm("Delete this set?")) return; await api("DELETE", `/api/set/${existing.id}`); closeSheet(); showWorkout(w.id, w.date === today(), { anchor: e.id }); };
      acts.append(del);
    }
    const ok = h(`<button class="icon ok" aria-label="Save">${CHECK}</button>`);
    ok.onclick = async () => {
      ok.disabled = true;
      const out = { warmup: wb.classList.contains("on"), notes: form.querySelector('[data-k="notes"]').value, ...collect() };
      if (existing) await api("PUT", `/api/set/${existing.id}`, out);
      else await api("POST", "/api/set", { entry_id: e.id, ...out });
      closeSheet(); showWorkout(w.id, w.date === today(), { anchor: e.id });
    };
    acts.append(ok);
  }, { dock: true });
  // keep the move's card in view just above the panel, with the set being edited marked
  const card = e._card;
  if (card) {
    card.querySelectorAll(".set").forEach((r, i) => r.classList.toggle("editing", i === n));
    requestAnimationFrame(() => {
      const ph = $(".sheet-card").offsetHeight;
      document.body.style.paddingBottom = ph + 20 + "px";
      const r = card.getBoundingClientRect();
      window.scrollBy({ top: r.bottom - (innerHeight - ph - 8), behavior: "smooth" });
    });
  }
}

// ------------------------------------------------------------ add a move
async function addMove(w) {
  const due = Object.fromEntries((await get("/api/due")).map(d => [d.group_id, d]));
  openSheet("Add move", body => {
    body.append(h(`<h2>Muscle group</h2>`));
    const g = h(`<div class="grid"></div>`);
    for (const gr of META.groups.filter(g => META.movements.some(m => !m.hidden && (m.muscle_group_id === g.id || m.secondary_groups.includes(g.name))))) {
      // mark groups at or past their goal (not counting today's workout), like the Due card
      const st = due[gr.id] && dueStatus(due[gr.id], w.date);
      const tag = st && st.since > 0 && st.left <= 0 ? `<span class="pill ${st.left < 0 ? "late" : ""}">${st.left < 0 ? `${-st.left}d overdue` : "due"}</span>` : "";
      const b = h(`<button class="gbtn ${tag ? (st.left < 0 ? "isdue late" : "isdue") : ""}">${bodyIcon(gr.name, 22)}<span>${esc(gr.name)}</span>${tag}</button>`);
      b.onclick = () => pushSheet(gr.name, b2 => pickMovement(b2, gr, w));
      g.append(b);
    }
    body.append(g);
  });
}

// how often in the last 6 months, so neglected moves stand out
const countText = n => n ? `<span class="${n === 1 ? "few" : ""}">${n}× in 6 mo</span>` : `<span class="none">not in 6 mo</span>`;
async function pickMovement(body, gr, w) {
  const [dueAll, counts] = await Promise.all([get("/api/due"), get("/api/recent-counts")]);
  const d = dueAll.find(x => x.group_id === gr.id);
  const lastIds = new Set(d?.last_movement_ids || []);
  const lastDate = d?.last;
  const main = META.movements.filter(m => m.muscle_group_id === gr.id && !m.hidden);
  const sec = META.movements.filter(m => m.muscle_group_id !== gr.id && !m.hidden && m.secondary_groups.includes(gr.name));
  const sort = a => a.sort((x, y) => (y.last || "").localeCompare(x.last || "") || y.times - x.times);
  const list = h(`<div class="pick"></div>`);
  const add = (m, note) => {
    const wasLast = lastIds.has(m.id);   // done for this group the last time it was worked
    const b = h(`<button class="${wasLast ? "waslast" : ""}"><span>${esc(m.name)}${note ? ` <small>${note}</small>` : ""}${wasLast ? ` <span class="pill">last time</span>` : ""}</span><small class="mcount">${m.last ? nice(m.last) : "never"}<br>${countText(counts[m.id] || 0)}</small></button>`);
    b.onclick = () => pushSheet(m.name, b2 => pickCombo(b2, m, w));
    list.append(b);
  };
  sort(main).forEach(m => add(m));
  sort(sec).forEach(m => add(m, "(also " + esc(movement(m.id) && META.groups.find(g => g.id === m.muscle_group_id).name) + ")"));
  body.append(list);
}

async function pickCombo(body, m, w) {
  m = movement(m.id);   // fresh, in case it was just edited
  const combos = await get(`/api/combos?movement_id=${m.id}`);
  if (m.description) body.append(h(`<p class="desc">${esc(m.description)}</p>`));
  if (combos.length) {
    body.append(h(`<h2>Done before</h2>`));
    const list = h(`<div class="pick"></div>`);
    combos.forEach((c, i) => {
      const b = h(`<button ${i >= 10 ? "hidden" : ""}><span>${esc(c.display_name)}<br>${moveTags(c)}</span><small>${nice(c.last)}<br>${c.times}×</small></button>`);
      b.onclick = () => startEntry(w, c);
      list.append(b);
    });
    body.append(list);
    if (combos.length > 10) {
      const more = h(`<button class="soft" style="width:100%;margin-top:8px">Show all ${combos.length} setups</button>`);
      more.onclick = () => { list.querySelectorAll("button[hidden]").forEach(b => b.hidden = false); more.remove(); };
      body.append(more);
    }
  }
  const xs = exercisesOf(m.id);
  body.append(h(`<h2>${combos.length ? "Something different" : "Choose"}</h2>`));
  const list = h(`<div class="pick"></div>`);
  for (const x of xs) {
    const b = h(`<button><span>${esc(x.display_name)}</span><small>${esc(x.mode)}</small></button>`);
    b.onclick = () => pushSheet(x.display_name, b2 => pickSetup(b2, m, x, w));
    list.append(b);
  }
  body.append(list);
  const ed = h(`<p style="text-align:center"><button class="ghost">Edit this move</button></p>`);
  ed.querySelector("button").onclick = () => editMovement(m, null, { nested: true });
  body.append(ed);
}

function pickSetup(body, m, x, w) {
  const state = { implement: "", brand: "", model: "", options: {} };
  const mode = x.mode;
  const draw = () => {
    body.innerHTML = "";
    if (["Machine", "Cable", "Cardio"].includes(mode)) {
      const brands = META.brands.filter(b => mode === "Cardio" ? b.cardio : b.resistance);
      body.append(h(`<h2>Brand</h2>`));
      const c = h(`<div class="chips"></div>`);
      for (const b of brands) {
        const el = h(`<button class="chip ${state.brand === b.name ? "on" : ""}">${esc(b.name)}</button>`);
        el.onclick = () => { state.brand = state.brand === b.name ? "" : b.name; state.model = ""; state.implement = ""; draw(); };
        c.append(el);
      }
      body.append(c);
      addChip(c, "Add brand", "New brand", async n => { state.brand = await addBrand(n, mode === "Cardio"); state.model = ""; state.implement = ""; draw(); });
      const br = brands.find(b => b.name === state.brand);
      if (br) {
        body.append(h(`<label>Model (optional)</label>`));
        const mc = h(`<div class="chips"></div>`);
        for (const md of br.models) {
          const el = h(`<button class="chip ${state.model === md ? "on" : ""}">${esc(md)}</button>`);
          el.onclick = () => { state.model = state.model === md ? "" : md; draw(); };
          mc.append(el);
        }
        body.append(mc);
        addChip(mc, "Add model", `New ${br.name} model`, async n => { state.model = await addModel(br.name, n); draw(); });
      }
    }
    if (["Free weight", "Bodyweight", "Cardio"].includes(mode)) {
      body.append(h(`<h2>${mode === "Cardio" ? "Or not a machine" : "Equipment"}</h2>`));
      const c = h(`<div class="chips"></div>`);
      for (const im of META.implements.filter(i => i.mode === mode)) {
        const el = h(`<button class="chip ${state.implement === im.name ? "on" : ""}">${esc(im.name)}</button>`);
        el.onclick = () => { state.implement = state.implement === im.name ? "" : im.name; if (state.implement) { state.brand = ""; state.model = ""; } draw(); };
        c.append(el);
      }
      body.append(c);
      addChip(c, "Add equipment", "New equipment", async n => { state.implement = await addImplement(n, mode); state.brand = ""; state.model = ""; draw(); });
    }
    for (const k of m.option_keys) {
      const voc = META.vocab[k];
      if (!voc) continue;
      const offered = choicesFor(movement(m.id), k);
      body.append(h(`<label>${esc(voc.label)}</label>`));
      const c = h(`<div class="chips"></div>`);
      for (const v of offered) {
        const el = h(`<button class="chip ${state.options[k] === v ? "on" : ""}">${esc(v)}</button>`);
        el.onclick = () => { state.options[k] = state.options[k] === v ? "" : v; draw(); };
        c.append(el);
      }
      body.append(c);
      const pickNew = async n => {
        const v = await addVocabValue(k, n);
        await api("POST", "/api/movement-choice", { movement_id: m.id, key: k, val: v }); await refreshMeta();
        state.options[k] = v; draw();
      };
      addChip(c, "Add", `New choice for ${voc.label.toLowerCase()}`, pickNew, voc.vals.filter(v => !offered.includes(v)));
    }
    const go = h(`<button class="big" style="margin-top:16px">Start ${esc(x.display_name)}</button>`);
    go.onclick = () => startEntry(w, { exercise_id: x.id, ...state });
    body.append(go);
  };
  draw();
}

async function startEntry(w, c) {
  const r = await api("POST", "/api/entry", { workout_id: w.id, exercise_id: c.exercise_id, implement: c.implement || "", brand: c.brand || "", model: c.model || "", options: c.options || {} });
  closeSheet();
  const fresh = await showWorkout(w.id, w.date === today(), { anchor: r.id });   // scrolls the new move into view
  if (r.existing) toast("Already in this workout, added below it");
  const e = fresh.entries.find(x => x.id === r.id);
  const q = new URLSearchParams({ exercise_id: e.exercise_id, implement: e.implement, brand: e.brand, model: e.model, options: JSON.stringify(e.options), before_workout: w.id });
  if (!e.lastTime) e.lastTime = await get(`/api/last?${q}`);
  setSheet(e, fresh);
}

// ------------------------------------------------------------ history
// History: a list (newest first) or a month calendar; the choice is remembered on this device
const histState = { month: null };   // "YYYY-MM" shown in calendar mode
async function showHistory() {
  $("#title").textContent = "History";
  view.innerHTML = "";
  const mode = localStorage.histMode || "list";
  const seg = h(`<div class="seg" style="margin-bottom:10px"><button class="chip ${mode === "list" ? "on" : ""}" data-m="list">List</button><button class="chip ${mode === "cal" ? "on" : ""}" data-m="cal">Calendar</button></div>`);
  seg.querySelectorAll("button").forEach(b => b.onclick = () => { localStorage.histMode = b.dataset.m; showHistory(); });
  view.append(seg);
  if (mode === "cal") return showCalendar();
  let ws = await get("/api/workouts?limit=40");
  const box = h(`<div></div>`);
  view.append(box);
  const more = h(`<button class="soft big">Older</button>`);
  const draw = list => { box.append(workoutList(list)); if (list.length < 40) more.remove(); };
  draw(ws);
  more.onclick = async () => { const next = await get(`/api/workouts?limit=40&before=${ws[ws.length - 1].date}`); ws = ws.concat(next); draw(next); };
  view.append(more);
}

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
async function showCalendar() {
  const box = h(`<div></div>`);
  view.append(box);
  const first = (await get("/api/first-date")).date || today();
  const draw = async () => {
    const ym = histState.month || today().slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const start = new Date(y, m - 1, 1), next = new Date(y, m, 1);
    const ws = await get(`/api/workouts?after=${ymd(start)}&before=${ymd(next)}&limit=200`);
    const byDate = {};
    for (const w of ws) (byDate[w.date] ||= []).push(w);
    const card = h(`<div class="card cal">
      <div class="row calhead"><button class="iconbtn" data-d="-1" aria-label="Previous month">‹</button>
        <input type="month" class="grow" value="${ym}" min="${first.slice(0, 7)}" max="${today().slice(0, 7)}">
        <button class="iconbtn" data-d="1" aria-label="Next month">›</button></div>
      <div class="calgrid"></div>
      <div class="small mute" style="margin-top:6px">${ws.length ? `${ws.length} workout${ws.length > 1 ? "s" : ""} this month. Tap a day to open it.` : "No workouts this month."}</div></div>`);
    const grid = card.querySelector(".calgrid");
    for (const d of ["M", "T", "W", "T", "F", "S", "S"]) grid.append(h(`<div class="calwd">${d}</div>`));
    for (let i = 0; i < (start.getDay() + 6) % 7; i++) grid.append(h(`<div></div>`));
    for (let d = new Date(start); d < next; d.setDate(d.getDate() + 1)) {
      const ds = ymd(d), day = byDate[ds] || [];
      const groups = [...new Set(day.flatMap(w => w.groups || []))];
      const cell = h(`<button type="button" class="calday ${day.length ? "has" : ""} ${ds === today() ? "today" : ""}" ${day.length ? "" : "disabled"} aria-label="${esc(nice(ds))}${day.length ? ": " + esc(day.map(w => w.title).join(", ")) : ""}">
        <span>${d.getDate()}</span><i>${groups.slice(0, 4).map(g => `<b style="background:${GROUP_COLOR[g] || "var(--acc)"}"></b>`).join("")}</i></button>`);
      if (day.length) cell.onclick = () => { location.hash = `#/workout/${day[day.length - 1].id}`; };
      grid.append(cell);
    }
    const go = ym2 => { histState.month = ym2; draw(); };
    card.querySelectorAll("[data-d]").forEach(b => {
      const t = new Date(y, m - 1 + Number(b.dataset.d), 1), tym = ymd(t).slice(0, 7);
      if (tym < first.slice(0, 7) || tym > today().slice(0, 7)) b.disabled = true;
      b.onclick = () => go(tym);
    });
    card.querySelector('input[type="month"]').onchange = ev => ev.target.value && go(ev.target.value);
    box.replaceChildren(card, ws.length ? workoutList(ws) : "");
  };
  await draw();
}

// ------------------------------------------------------------ charts
const COLORS = ["#f97316", "#38bdf8", "#84cc16", "#d946ef", "#eab308", "#f43f5e", "#14b8a6", "#8b5cf6", "#94a3b8", "#fb7185"];   // orange first, to match the accent
const METRICS = {
  strength: [["est_1rm", "Est. 1-rep max (lb)"], ["top_weight", "Heaviest set (lb)"], ["volume", "Volume (lb × reps)"], ["reps", "Total reps"]],
  cardio: [["duration_min", "Time (min:sec)"], ["resistance", "Resistance level"], ["distance_mi", "Distance (mi)"], ["mph", "Speed (mph)"], ["calories", "Calories"]],
  timed: [["duration_s", "Seconds"]],
  group: [["volume", "Volume (lb × reps)"], ["reps", "Total reps"], ["sets", "Sets"]],
  group_cardio: [["duration_min", "Time (min:sec)"], ["distance_mi", "Distance (mi)"], ["calories", "Calories"], ["sets", "Sessions"]],
};
const chartState = { group: null, movement: null, metric: null, range: null, shown: new Map(), editing: null,
  setNos: [], split: false,   // which working-set numbers to use ([] = all), and one line per set number
  gap: null };   // days between points before the line breaks; loaded from data/settings.json
const GAPS = [[31, "1 month"], [92, "3 months"], [183, "6 months"], [365, "1 year"], [100000, "Always"]];
const setupKey = s => JSON.stringify([s.display_name, equip(s), s.options]);   // one chart line per setup
const ORD = n => n + (n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th");
// a day's measures from some of its working sets (by_set entries)
function setMetrics(list, kind) {
  if (kind === "timed") return { duration_s: list.length ? Math.max(...list.map(x => x.duration_s || 0)) || null : null };
  const ws = list.filter(x => x.r);
  if (!ws.length) return { top_weight: null, est_1rm: null, volume: null, reps: null };
  return { top_weight: Math.max(...ws.map(x => x.w)) || null, est_1rm: +Math.max(...ws.map(x => x.w * (1 + x.r / 30))).toFixed(1) || null,
           volume: Math.round(ws.reduce((a, x) => a + x.w * x.r, 0)) || null, reps: ws.reduce((a, x) => a + x.r, 0) || null };
}
// apply the set-number filter / split to the server's series
function bySetSeries(series, kind) {
  const nos = chartState.setNos;
  if (!(kind === "strength" || kind === "timed") || (!nos.length && !chartState.split)) return series;
  const out = [];
  for (const s of series) {
    if (!chartState.split) {
      out.push({ ...s, points: s.points.map(p => ({ ...p, ...setMetrics((p.by_set || []).filter((_, i) => nos.includes(i + 1)), kind) })) });
      continue;
    }
    const most = Math.max(0, ...s.points.map(p => (p.by_set || []).length));
    for (let n = 1; n <= most; n++) {
      if (nos.length && !nos.includes(n)) continue;
      const pts = s.points.filter(p => (p.by_set || []).length >= n).map(p => ({ ...p, ...setMetrics([p.by_set[n - 1]], kind) }));
      if (pts.length) out.push({ ...s, setNo: n, points: pts });
    }
  }
  return out;
}
const DEFAULT_LINES = 4;   // the most-logged setups are shown; the rest start hidden

async function showCharts(mid) {
  $("#title").textContent = "Charts";
  view.innerHTML = "";
  // a move id, or "g<group id>" for the whole muscle group as one line
  if (mid && String(mid).startsWith("g")) { chartState.movement = String(mid); chartState.group = +String(mid).slice(1); }
  else if (mid) { chartState.movement = +mid; chartState.group = movement(+mid).muscle_group_id; }
  if (chartState.gap == null) { const st = await get("/api/settings"); chartState.gap = st.chart_gap_days; chartState.range = st.chart_range; chartState.fit = st.chart_fit !== false; chartState.zero = !!st.chart_zero; }
  const pick = h(`<div></div>`);   // group and move pickers, above the chart
  pick.append(h(`<div class="sec-label">Muscle group</div>`));
  const gchips = h(`<div class="chips"></div>`);
  for (const g of liveGroups()) {
    const b = h(`<button class="chip gchip ${chartState.group === g.id ? "on" : ""}">${bodyIcon(g.name, 18)}${esc(g.name)}</button>`);
    b.onclick = () => { location.hash = `#/charts/g${g.id}`; };   // picking a body part opens its "All moves" chart
    gchips.append(b);
  }
  pick.append(gchips);
  if (!chartState.group) { view.append(pick, h(`<p class="mute">Pick a muscle group.</p>`)); return; }
  const ms = META.movements.filter(m => m.muscle_group_id === chartState.group && m.times).sort((a, b) => b.times - a.times);
  pick.append(h(`<div class="sec-label">Move</div>`));
  const mchips = h(`<div class="chips"></div>`);
  const gkey = `g${chartState.group}`;
  const allB = h(`<button class="chip ${chartState.movement === gkey ? "on" : ""}">All moves</button>`);
  allB.onclick = () => { location.hash = `#/charts/${gkey}`; };
  mchips.append(allB);
  for (const m of ms) {
    const b = h(`<button class="chip ${chartState.movement === m.id ? "on" : ""}">${esc(m.name)}</button>`);
    b.onclick = () => { location.hash = `#/charts/${m.id}`; };
    mchips.append(b);
  }
  pick.append(mchips);
  if (!chartState.movement) { view.append(pick); return; }
  // page title: the chosen move, with its muscle group beside it
  const isGroup = typeof chartState.movement === "string";
  $("#title").textContent = isGroup ? "All moves" : movement(chartState.movement).name;
  $("#sub").textContent = META.groups.find(g => g.id === chartState.group)?.name || "";
  const data = await get(isGroup ? `/api/group-history?group_id=${chartState.group}` : `/api/history?movement_id=${chartState.movement}`);
  const kind = data.movement.kind;
  const metrics = METRICS[kind];
  if (!metrics.some(([k]) => k === chartState.metric)) chartState.metric = metrics[0][0];
  const card = h(`<div class="card"></div>`);
  const mc = h(`<div class="chips"></div>`);
  for (const [k, label] of metrics) {
    const b = h(`<button class="chip sm ${chartState.metric === k ? "on" : ""}">${esc(label)}</button>`);
    b.onclick = () => { chartState.metric = k; keepScroll(() => showCharts(chartState.movement)); };
    mc.append(b);
  }
  // ---- time range: shortcuts, plus From/To month-year spinners; the choice is saved as the new default
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const PRESETS = [["3m", "3 months", 91], ["1y", "1 year", 365], ["3y", "3 years", 1096], ["all", "All", 0]];
  const allDates = data.series.flatMap(s => s.points.map(p => p.date)).sort();
  const firstYM = (allDates[0] || today()).slice(0, 7), nowYM = today().slice(0, 7);
  const ymLabel = ym => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
  const bounds = () => {   // [fromYM, toYM, sinceDate, untilDate]
    const r = chartState.range;
    if (r && typeof r === "object") return [r.from, r.to, r.from + "-01", r.to + "-31"];
    const days = (PRESETS.find(p => p[0] === r) || PRESETS[3])[2];
    if (!days) return [firstYM, nowYM, "0000", "9999"];
    const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    return [since.slice(0, 7), nowYM, since, "9999"];
  };
  let saveT = 0;
  const saveRange = () => { clearTimeout(saveT); saveT = setTimeout(() => api("PUT", "/api/settings", { chart_range: chartState.range }), 600); };
  const rc = h(`<div class="chips"></div>`);
  const drawPresets = () => {
    rc.innerHTML = "";
    for (const [k, label] of PRESETS) {
      const b = h(`<button class="chip sm ${chartState.range === k ? "on" : ""}">${label}</button>`);
      b.onclick = () => { chartState.range = k; chartState.editing = null; saveRange(); drawPresets(); drawRange(); renderBody(); };
      rc.append(b);
    }
  };
  const rangeBox = h(`<div></div>`);
  const drawRange = () => {
    const [f, t] = bounds();
    rangeBox.innerHTML = "";
    const tiles = h(`<div class="tiles two"></div>`);
    for (const [which, label, ym] of [["from", "From", f], ["to", "To", t]]) {
      const b = h(`<button type="button" class="tile ${chartState.editing === which ? "on" : ""}"><span>${label}</span><b>${ymLabel(ym)}</b></button>`);
      b.onclick = () => { chartState.editing = chartState.editing === which ? null : which; drawRange(); };
      tiles.append(b);
    }
    rangeBox.append(tiles);
    if (!chartState.editing) return;
    const ym = chartState.editing === "from" ? f : t;
    const y0 = +firstYM.slice(0, 4), y1 = +nowYM.slice(0, 4), years = range(y0, y1);
    const mc = makeCol(MONTHS, v => v, +ym.slice(5, 7) - 1, "mon");
    const yc = makeCol(years, v => v, years.indexOf(Math.min(y1, Math.max(y0, +ym.slice(0, 4)))), "yr");
    const change = () => {
      const [cf, ct] = bounds();
      let nf = cf, nt = ct;
      const v = `${yc.value()}-${String(mc.idx + 1).padStart(2, "0")}`;
      if (chartState.editing === "from") { nf = v; if (nt < nf) nt = nf; } else { nt = v; if (nf > nt) nf = nt; }
      chartState.range = { from: nf, to: nt };
      saveRange(); drawPresets();
      tiles.querySelectorAll(".tile b")[0].textContent = ymLabel(nf);
      tiles.querySelectorAll(".tile b")[1].textContent = ymLabel(nt);
      renderBody();
    };
    mc.onchange = yc.onchange = change;
    rangeBox.append(wheelRow([mc, yc]));
  };
  drawPresets(); drawRange();
  // date axis: zoom to the logged days, or span the whole chosen range even where nothing was logged; remembered
  const axisChips = (key, setting, choices) => {   // a remembered either/or choice about one axis
    const box = h(`<div class="chips"></div>`);
    const draw = () => {
      box.innerHTML = "";
      for (const [v, label] of choices) {
        const b = h(`<button class="chip sm ${chartState[key] === v ? "on" : ""}" aria-pressed="${chartState[key] === v}">${label}</button>`);
        b.onclick = () => {
          chartState[key] = v; draw(); renderBody();
          api("PUT", "/api/settings", { [setting]: v }).catch(e => toast(`Choice not saved: ${e.message}`, 4000));
        };
        box.append(b);
      }
    };
    draw();
    return box;
  };
  const fc = axisChips("fit", "chart_fit", [[true, "Fit to data"], [false, "Full range"]]);
  const vc = axisChips("zero", "chart_zero", [[false, "Fit to data"], [true, "Start at zero"]]);   // the vertical axis
  const axisWindow = () => {   // [start, end] of the chosen range in ms, or null to fit the data
    if (chartState.fit) return null;
    const [f, to, since] = bounds();
    const from = new Date((since === "0000" ? allDates[0] || f + "-01" : since) + "T00:00").getTime();
    const monthEnd = new Date(+to.slice(0, 4), +to.slice(5, 7), 1).getTime() - 1, tonight = new Date(today() + "T23:59").getTime();
    const end = Math.min(monthEnd, tonight);   // never past today: nothing can be logged there
    return [from, end > from ? end : monthEnd];
  };

  const gc = h(`<div class="chips"></div>`);
  for (const [d, label] of GAPS) {
    const b = h(`<button class="chip sm ${chartState.gap === d ? "on" : ""}">${label}</button>`);
    b.onclick = async () => { chartState.gap = d; await api("PUT", "/api/settings", { chart_gap_days: d }); keepScroll(() => showCharts(chartState.movement)); };
    gc.append(b);
  }
  // ---- sets: pick set numbers (none picked = all) and/or one line per set number
  const sc = h(`<div class="chips"></div>`);
  const maxSet = Math.min(10, Math.max(0, ...data.series.flatMap(s => s.points.map(p => (p.by_set || []).length))));
  const drawSets = () => {
    sc.innerHTML = "";
    const all = h(`<button class="chip sm ${chartState.setNos.length ? "" : "on"}">All sets</button>`);
    all.onclick = () => { chartState.setNos = []; drawSets(); renderBody(); };
    sc.append(all);
    for (let n = 1; n <= maxSet; n++) {
      const b = h(`<button class="chip sm ${chartState.setNos.includes(n) ? "on" : ""}">${ORD(n)}</button>`);
      b.onclick = () => { const on = chartState.setNos.includes(n); chartState.setNos = on ? chartState.setNos.filter(x => x !== n) : [...chartState.setNos, n].sort((a, b) => a - b); drawSets(); renderBody(); };
      sc.append(b);
    }
    const sp = h(`<button class="chip sm ${chartState.split ? "on" : ""}" style="margin-left:auto">Split by set</button>`);
    sp.onclick = () => { chartState.split = !chartState.split; drawSets(); renderBody(); };
    sc.append(sp);
  };
  drawSets();
  const body = h(`<div></div>`);
  // the group/move pickers, then the chart, then the options that change what it shows
  card.append(h(`<div class="sec-label">Measure</div>`), mc);
  if (maxSet > 1 && (kind === "strength" || kind === "timed")) card.append(h(`<div class="sec-label">Sets</div>`), sc);
  card.append(h(`<div class="sec-label">Time range</div>`), rc, rangeBox, h(`<div class="sec-label">Date axis</div>`), fc, h(`<div class="sec-label">Vertical axis</div>`), vc, h(`<div class="sec-label">Connect dots within</div>`), gc);
  const chartCard = h(`<div class="card"></div>`);
  chartCard.append(body);
  view.append(pick, chartCard, card);
  view.append(h(`<p class="mute small">Each line is one setup (equipment + options). The ${DEFAULT_LINES} most-logged in the time range are shown (plus the setup you came from, if you tapped a move's chart button); tap any setup in the list to show or hide it. Warm-up sets are left out, so the "1st" set is the first working set. "Split by set" draws one line per set number. Dots further apart than "Connect dots within" aren't joined.</p>`));

  // redraw the chart and legend without the page jumping: hold the height, then put the scroll back
  function renderBody() {
    const y = window.scrollY;
    body.style.minHeight = body.offsetHeight + "px";
    try { drawBody(); } finally { body.style.minHeight = ""; window.scrollTo(0, y); }
  }
  function drawBody() {
    body.innerHTML = "";
    const [, , since, until] = bounds();
    const inRange = p => p.date >= since && p.date <= until;
    // rank setups by days logged within the range; a setup opened from a move card goes first
    const focus = chartState.focus?.movement === chartState.movement ? chartState.focus.key : null;
    const src = bySetSeries(data.series, kind);
    // when split by set, the setups keep their usual order (most days first) and their sets follow in number order
    const setupDays = {};
    for (const s of data.series) setupDays[setupKey(s)] = s.points.filter(inRange).length;
    const series = src.map(s => ({ ...s, setup: setupKey(s), key: setupKey(s) + (s.setNo ? `#${s.setNo}` : ""), pts: s.points.filter(p => inRange(p) && p[chartState.metric] != null) }))
      .filter(s => s.pts.length)
      .sort((a, b) => (b.setup === focus) - (a.setup === focus) || setupDays[b.setup] - setupDays[a.setup] || a.display_name.localeCompare(b.display_name) || a.setup.localeCompare(b.setup) || (a.setNo || 0) - (b.setNo || 0))
      .map((s, i) => ({ ...s, color: COLORS[i % COLORS.length] }));
    const win = axisWindow();
    if (!series.length && win) body.append(drawChart([], null, win));   // an empty stretch still shows its dates
    if (!series.length) { body.append(h(`<p class="mute">Nothing recorded for this measure in this range.</p>`)); return; }
    const readout = h(`<div class="small" style="min-height:20px;margin-top:6px">Tap the chart to read a point.</div>`);
    const extra = series.some(x => x.setup === focus) ? 1 : 0;   // the setup you came from is shown on top of the usual ones
    const visible = (s, i) => chartState.shown.has(s.key) ? chartState.shown.get(s.key) : i < DEFAULT_LINES + extra;
    body.append(drawChart(series.filter(visible), readout, win), readout);
    if (series.length > DEFAULT_LINES) {
      const nOn = series.filter(visible).length;
      const bar = h(`<div class="chips" style="margin-top:10px"><span class="small mute grow">${nOn} of ${series.length} lines shown</span>
        <button class="chip sm ${nOn === series.length ? "on" : ""}" data-a="all">Show all</button><button class="chip sm" data-a="top">Top ${DEFAULT_LINES + extra} only</button></div>`);
      bar.querySelector('[data-a="all"]').onclick = () => { series.forEach(s => chartState.shown.set(s.key, true)); renderBody(); };
      bar.querySelector('[data-a="top"]').onclick = () => { series.forEach(s => chartState.shown.delete(s.key)); renderBody(); };
      body.append(bar);
    }
    const leg = h(`<div class="legend"></div>`);
    series.forEach((s, i) => {
      const best = Math.max(...s.pts.map(p => p[chartState.metric]));
      const b = h(`<button class="${visible(s, i) ? "" : "off"}"><span class="sw" style="background:${s.color}"></span><span class="grow">${esc(s.display_name)}${s.setNo ? ` · <b>${ORD(s.setNo)} set</b>` : ""}<br><span class="mute small">${esc(String(s.kind).startsWith("group") ? "every move with this as its main group" : setupText(s) || "—")}</span></span><span class="mute small" style="text-align:right">${s.pts.length} days<br>best ${metricText(chartState.metric, best)}</span></button>`);
      b.onclick = () => { chartState.shown.set(s.key, !visible(s, i)); renderBody(); };
      leg.append(b);
    });
    body.append(leg);
    // setups logged in this range but with nothing for this measure (e.g. old Precor sessions never recorded distance)
    const missing = data.series.filter(s => s.points.some(inRange) && !s.points.some(p => inRange(p) && p[chartState.metric] != null));
    if (missing.length) {
      const label = metrics.find(([k]) => k === chartState.metric)[1].replace(/ \(.*\)$/, "").toLowerCase();
      body.append(h(`<p class="mute small" style="margin:8px 0 0">No ${esc(label)} recorded for: ${missing.map(s => esc([s.display_name, setupText(s)].filter(Boolean).join(" · "))).join("; ")}.</p>`));
    }
  }
  renderBody();
}

function drawChart(series, readout, win) {   // win: [start, end] ms for the date axis; null = fit the data
  const W = Math.max(340, Math.min(680, view.clientWidth - 26)), H = W < 500 ? 280 : 300, L = 40, R = 8, T = 10, B = 26;
  const metric = chartState.metric;
  const all = series.flatMap(s => s.pts);
  if (!all.length && !win) return h(`<p class="mute">All lines are hidden.</p>`);
  const t = d => new Date(d + "T12:00").getTime();
  let [x0, x1] = win || [Math.min(...all.map(p => t(p.date))), Math.max(...all.map(p => t(p.date)))];
  if (x0 === x1) { x0 -= 864e5 * 15; x1 += 864e5 * 15; }
  let y0 = all.length ? Math.min(...all.map(p => p[metric])) : 0, y1 = all.length ? Math.max(...all.map(p => p[metric])) : 4;
  // headroom above and below the data, then widen to whole gridline steps so the extremes never touch the edge
  const pad = (y1 - y0) * 0.12 || Math.max(1, y1 * 0.1);
  const lo = chartState.zero ? 0 : Math.max(0, y0 - pad), hi = y1 + pad, gs = niceStep((hi - lo) / 4);
  y0 = Math.max(0, Math.floor(lo / gs) * gs); y1 = Math.ceil(hi / gs) * gs;
  const X = v => L + (v - x0) / (x1 - x0) * (W - L - R), Y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  const step = niceStep((y1 - y0) / 4);
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step)
    svg += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/>${all.length ? `<text x="${L - 6}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="currentColor" opacity=".6">${num(v)}</text>` : ""}`;
  const span = (x1 - x0) / 864e5, ticks = [];
  const d0 = new Date(x0), d1 = new Date(x1);
  if (span > 500) for (let y = d0.getFullYear() + 1; y <= d1.getFullYear(); y++) ticks.push([new Date(y, 0, 1), String(y)]);
  else if (span <= 45) for (let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 3); d <= d1; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) ticks.push([d, d.toLocaleDateString(undefined, { month: "short", day: "numeric" })]);
  else for (let d = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); d <= d1; d = new Date(d.getFullYear(), d.getMonth() + (span > 200 ? 2 : 1), 1)) ticks.push([d, d.toLocaleDateString(undefined, { month: "short" })]);
  const every = Math.ceil(ticks.length / 9);
  ticks.forEach(([d, label], i) => { if (i % every === 0) svg += `<text x="${X(d.getTime())}" y="${H - 8}" font-size="11" text-anchor="${X(d.getTime()) > W - R - 16 ? "end" : "middle"}" fill="currentColor" opacity=".6">${label}</text>`; });
  for (const s of series) {
    // break the line where more than ~3 months pass between points
    let seg = [];
    const flush = () => { if (seg.length > 1) svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" points="${seg.join(" ")}"/>`; seg = []; };
    s.pts.forEach((p, i) => {
      if (i && t(p.date) - t(s.pts[i - 1].date) > chartState.gap * 864e5) flush();
      seg.push(`${X(t(p.date)).toFixed(1)},${Y(p[metric]).toFixed(1)}`);
    });
    flush();
    for (const p of s.pts) svg += `<circle cx="${X(t(p.date)).toFixed(1)}" cy="${Y(p[metric]).toFixed(1)}" r="${s.pts.length > 120 ? 1.6 : 3}" fill="${s.color}"/>`;
  }
  svg += `<line id="cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="currentColor" opacity="0"/></svg>`;
  const el = h(`<div style="color:var(--ink)">${svg}</div>`);
  const svgEl = el.querySelector("svg");
  svgEl.addEventListener("click", ev => {
    const r = svgEl.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width * W, py = (ev.clientY - r.top) / r.height * H;
    let best = null;
    for (const s of series) for (const p of s.pts) {
      const d = Math.hypot((X(t(p.date)) - px) / 2, Y(p[metric]) - py);
      if (!best || d < best.d) best = { d, s, p };
    }
    if (!best) return;
    const c = svgEl.querySelector("#cursor"); c.setAttribute("x1", X(t(best.p.date))); c.setAttribute("x2", X(t(best.p.date))); c.setAttribute("opacity", ".3");
    readout.innerHTML = `<span class="sw" style="display:inline-block;vertical-align:-2px;background:${best.s.color}"></span> <b>${metricText(metric, best.p[metric])}</b> · ${esc(nice(best.p.date))} · ${esc(best.s.display_name)} ${esc(equip(best.s))} · <a href="#/workout/${best.p.workout_id}">open workout</a>`;
  });
  return el;
}
function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }

// ------------------------------------------------------------ settings
// Settings is a short menu; each topic has its own page (#/settings/<topic>).
const SETTINGS_PAGES = { goals: showGoals, moves: showMovesPage, brands: showBrandsPage, equipment: showEquipmentPage, options: showOptionsPage, backup: showBackup };
const KINDS = { strength: "Weight and reps", timed: "Timed hold", cardio: "Cardio" };
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function navRow(title, detail, href) {
  return h(`<a class="navrow" href="${href}"><span class="grow"><b>${esc(title)}</b><span class="small mute">${esc(detail)}</span></span><span class="mute">›</span></a>`);
}
function settingsPage(title, intro) {
  $("#title").textContent = title;
  view.replaceChildren(h(`<a class="backlink" href="#/settings">‹ Settings</a>`), h(`<p class="desc">${esc(intro)}</p>`));
}

async function showSettings(topic) {
  if (SETTINGS_PAGES[topic]) return SETTINGS_PAGES[topic]();
  $("#title").textContent = "Settings";
  const due = (await get("/api/due")).filter(g => liveGroups().some(x => x.id === g.group_id));
  view.innerHTML = "";
  const goals = h(`<div class="card navlist"></div>`);
  goals.append(navRow("Goals", `How often to work each body part · ${due.filter(g => g.goal).length} of ${due.length} set`, "#/settings/goals"));
  goals.append(navRow("Backup", "Save your log to a file, or restore one", "#/settings/backup"));
  view.append(goals);
  // appearance: saved on this device only, so a phone and a computer can differ
  const cur = localStorage.getItem("theme") || "light";
  const ap = h(`<div class="card"><b>Appearance</b><div class="seg" style="margin-top:8px">${[["light", "Light"], ["dark", "Dark"], ["auto", "Match device"]].map(([k, l]) =>
    `<button class="chip ${k === cur ? "on" : ""}" data-t="${k}">${l}</button>`).join("")}</div><p class="small mute" style="margin:8px 0 0">Saved on this device only.</p></div>`);
  ap.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
    localStorage.setItem("theme", b.dataset.t); applyTheme();   // applyTheme is in index.html
    ap.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("on", x === b));
  });
  view.append(ap);
  const cat = h(`<div class="card navlist"></div>`);
  cat.append(
    navRow("Moves", `${plural(META.movements.filter(m => !m.hidden).length, "move")} · add, edit or hide`, "#/settings/moves"),
    navRow("Machine brands", `${plural(META.brands.length, "brand")} · add the ones at your gym`, "#/settings/brands"),
    navRow("Other equipment", "Barbells, dumbbells, bodyweight…", "#/settings/equipment"),
    navRow("Move options", "Grip, stance, incline and other choices", "#/settings/options"));
  view.append(h(`<h2>Customize what you can log</h2>`), cat,
    h(`<p class="desc">You rarely need these. Most things can also be added with a “+ Add” button while you log a move.</p>`));
}

// goals: how often each body part should be the main focus of a workout
async function showGoals() {
  const [dueNow, settings] = await Promise.all([get("/api/due"), get("/api/settings")]);
  settingsPage("Goals", "How often do you want to work each body part? When it's time, it shows under Due on Today.");
  const gcard = h(`<div class="card"></div>`);
  const opts = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 21, 28, 30, 45, 60];
  for (const g of dueNow.filter(x => liveGroups().some(y => y.id === x.group_id))) {
    const st = dueStatus(g);
    const vals = opts.includes(g.goal) ? opts : [...opts, g.goal].sort((a, b) => a - b);
    const row = h(`<div class="row goalrow">${bodyIcon(g.group, 26)}<span class="grow"><b>${esc(g.group)}</b><br><span class="small mute">${g.typical ? `lately every ~${plural(g.typical, "day")}` : "no recent pattern"}${g.last ? ` · last ${st && st.since === 0 ? "today" : nice(g.last)}` : ""}</span></span>
      <select aria-label="${esc(g.group)} goal">${vals.map(v => `<option value="${v}" ${v === g.goal ? "selected" : ""}>${v ? (v === 1 ? "every day" : `every ${v} days`) : "no goal"}</option>`).join("")}</select></div>`);
    row.querySelector("select").onchange = async ev => {
      // save every group's current goal, so the ones still on "lately" don't drift later
      const goals = Object.fromEntries(dueNow.map(x => [x.group, x.goal]));
      Object.assign(goals, settings.group_goals || {});
      goals[g.group] = g.goal = +ev.target.value;
      settings.group_goals = goals;
      await api("PUT", "/api/settings", { group_goals: goals }); toast(`${g.group}: ${ev.target.selectedOptions[0].text}`);
    };
    gcard.append(row);
  }
  view.append(gcard);
}

// ---- adding to the catalog; used by the settings pages and by "+ Add" while logging. Each returns the saved name.
async function saveBrand(b) {
  await api("POST", "/api/brand", { name: b.name, resistance: !!b.resistance, cardio: !!b.cardio, models: b.models }); await refreshMeta();
}
async function addBrand(name, cardio) {
  const old = META.brands.find(b => sameName(b.name, name));   // maybe known, but only for the other kind of move
  const b = old ? { ...old } : { name, resistance: 0, cardio: 0, models: [] };
  b[cardio ? "cardio" : "resistance"] = 1;
  await saveBrand(b); return b.name;
}
async function addModel(brand, name) {
  const b = META.brands.find(x => x.name === brand), old = b.models.find(m => sameName(m, name));
  if (!old) await saveBrand({ ...b, models: [...b.models, name] });
  return old || name;
}
async function addImplement(name, mode) {
  const old = META.implements.find(i => sameName(i.name, name));
  if (old && old.mode !== mode) throw new Error(`${old.name} is already listed under ${old.mode}`);
  if (!old) { await api("POST", "/api/implement", { name, mode }); await refreshMeta(); }
  return old ? old.name : name;
}
// the choices of an option that this move offers, in the shared list's order (all of them if the move has no list of its own)
function choicesFor(m, key) {
  const all = META.vocab[key]?.vals || [], own = m.option_vals?.[key];
  return own ? all.filter(v => own.includes(v)) : all;
}
async function saveVocab(key, vals) {
  await api("POST", "/api/vocab", { key, label: META.vocab[key].label, vals }); await refreshMeta();
}
async function addVocabValue(key, name) {
  const vals = META.vocab[key].vals, old = vals.find(v => sameName(v, name));
  if (!old) await saveVocab(key, [...vals, name]);
  return old || name;
}
// text box + Add button; also adds on Return
function addForm(placeholder, onAdd) {
  const f = h(`<form class="row addform"><input class="grow" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off"><button>Add</button></form>`);
  f.onsubmit = async ev => {
    ev.preventDefault();
    const name = f.querySelector("input").value.trim(), btn = f.querySelector("button");
    if (!name || btn.disabled) return;
    btn.disabled = true;
    try { await onAdd(name); } catch (e) { toast(e.message, 3000); } finally { btn.disabled = false; }
  };
  return f;
}
// "+ Add" chip that turns into a text box under its row of chips
// others: known names to pick from instead of typing
function addChip(chips, label, placeholder, onAdd, others = []) {
  const b = h(`<button class="chip addchip">+ ${esc(label)}</button>`);
  b.onclick = () => {
    b.remove();
    const f = addForm(placeholder, onAdd);
    if (!others.length) { chips.after(f); f.querySelector("input").focus(); return; }
    const box = h(`<div class="addbox"><div class="small mute">Other choices. Tap one to add it to this move:</div><div class="chips"></div></div>`);
    for (const o of others) {
      const c = h(`<button class="chip sm">${esc(o)}</button>`);
      c.onclick = () => onAdd(o).catch(e => toast(e.message, 3000));
      box.querySelector(".chips").append(c);
    }
    box.append(f); chips.after(box);
  };
  chips.append(b);
}
// a list of names with ✕ to remove and a box to add; save(list) stores it.
// used: names that were logged and so can't be removed; confirm(name, remove) asks first
function nameList(vals, placeholder, save, { used = [], confirm = null } = {}) {
  const box = h(`<div></div>`);
  let list = [...vals];
  const draw = () => {
    const chips = h(`<div class="chips">${list.length ? "" : `<span class="small mute">None yet</span>`}</div>`);
    for (const v of list) {
      if (used.includes(v)) { chips.append(h(`<span class="chip">${esc(v)}</span>`)); continue; }
      const c = h(`<span class="chip namechip">${esc(v)}<button aria-label="Remove ${esc(v)}">✕</button></span>`);
      c.querySelector("button").onclick = confirm ? () => confirm(v, () => save(list.filter(x => x !== v))) : async () => { const next = list.filter(x => x !== v); await save(next); list = next; draw(); toast(`Removed ${v}. Past workouts keep it.`, 2500); };
      chips.append(c);
    }
    box.replaceChildren(chips, addForm(placeholder, async name => {
      if (list.some(x => sameName(x, name))) throw new Error(`${name} is already there`);
      const next = [...list, name]; await save(next); list = next; draw(); toast(`Added ${name}`);
    }));
  };
  draw();
  return box;
}

// "Are you sure?" step for something in the catalog that was never logged. remove: what to DELETE, or a function that does it.
// done: runs after the panel closes; null = go back to the panel step before this one instead
function confirmDelete(what, name, remove, done, list = `${what}s`) {
  pushSheet(`Delete ${what}?`, body => {
    const keep = h(`<button class="big">Keep ${what}</button>`);
    keep.onclick = () => { sheet.stack.pop(); drawSheet(); };
    const go = h(`<p style="text-align:center;margin-top:20px"><button class="danger">Yes, delete ${esc(name)}</button></p>`);
    go.querySelector("button").onclick = async () => {
      try { if (typeof remove === "string") await api("DELETE", remove); else await remove(); await refreshMeta(); }
      catch (e) { return toast(e.message.replace(/^ValueError: /, ""), 3000); }
      if (done) closeSheet(); else { sheet.stack.pop(); drawSheet(); }
      toast(`Deleted ${name}`); done?.();
    };
    body.append(h(`<div class="card"><b>Are you sure?</b> This removes ${esc(name)} from your list of ${esc(list)}. You've never logged it, so no workouts change.</div>`), keep, go);
  });
}

function showBrandsPage() {
  settingsPage("Machine brands", "The brands you can pick for machine, cable and cardio moves. Tap one to change it.");
  view.append(addForm("New brand", async name => {
    if (META.brands.some(b => sameName(b.name, name))) throw new Error(`${name} is already there`);
    await addBrand(name, false); keepScroll(showBrandsPage); editBrand(name);
  }));
  const list = h(`<div class="card navlist"></div>`);
  for (const b of META.brands) {
    const use = [b.resistance && "Strength", b.cardio && "Cardio"].filter(Boolean).join(" + ") || "Not offered";
    const row = h(`<button class="navrow"><span class="grow"><b>${esc(b.name)}</b><span class="small mute">${esc([use, ...b.models].join(" · "))}</span></span><span class="mute">›</span></button>`);
    row.onclick = () => editBrand(b.name);
    list.append(row);
  }
  view.append(list);
}
function editBrand(name) {
  openSheet(name, body => {
    const now = () => META.brands.find(b => b.name === name);
    const redraw = () => keepScroll(showBrandsPage);
    body.append(h(`<label>Offer it for</label>`));
    const c = h(`<div class="chips"></div>`);
    for (const [k, l] of [["resistance", "Strength machines and cables"], ["cardio", "Cardio"]]) {
      const b = h(`<button class="chip ${now()[k] ? "on" : ""}">${l}</button>`);
      b.onclick = async () => { await saveBrand({ ...now(), [k]: !now()[k] }); b.classList.toggle("on", !!now()[k]); redraw(); };
      c.append(b);
    }
    body.append(c, h(`<label>Models (optional)</label>`), nameList(now().models, "New model", async models => { await saveBrand({ ...now(), models }); redraw(); },
      { used: now().used_models, confirm: (v, remove) => confirmDelete("model", v, remove, null, `${name} models`) }));
    if (now().models.some(m => now().used_models.includes(m))) body.append(h(`<p class="small mute" style="margin:0">Models without an ✕ have been logged, so they can't be deleted.</p>`));
    if (now().times) body.append(h(`<p class="small mute" style="text-align:center">${esc(name)} has been logged ${plural(now().times, "time")}, so it can't be deleted. To stop seeing it when you log, turn off both buttons under “Offer it for”.</p>`));
    else {
      const del = h(`<p style="text-align:center;margin:10px 0 0"><button class="danger">Delete this brand</button></p>`);
      del.querySelector("button").onclick = () => confirmDelete("brand", name, `/api/brand/${now().id}`, redraw);
      body.append(del);
    }
  });
}

function showEquipmentPage() {
  settingsPage("Other equipment", "What you can pick for moves that don't use a branded machine.");
  for (const mode of ["Free weight", "Bodyweight", "Cardio"]) {
    const card = h(`<div class="card"><b>${mode}</b><div class="chips">${META.implements.filter(i => i.mode === mode).map(i => `<span class="chip">${esc(i.name)}</span>`).join("")}</div></div>`);
    card.append(addForm(`New ${mode.toLowerCase()} equipment`, async name => {
      if (META.implements.some(i => i.mode === mode && sameName(i.name, name))) throw new Error(`${name} is already there`);
      await addImplement(name, mode); keepScroll(showEquipmentPage); toast(`Added ${name}`);
    }));
    view.append(card);
  }
}

function showOptionsPage() {
  settingsPage("Move options", "The full list of choices for each detail, such as grip or stance. Each move offers only the ones you pick for it.");
  view.append(addForm("New option, e.g. Tempo", async name => {
    const key = name.toLowerCase();
    if (META.vocab[key] || Object.values(META.vocab).some(v => sameName(v.label, name))) throw new Error(`${name} is already there`);
    await api("POST", "/api/vocab", { key, label: name[0].toUpperCase() + name.slice(1), vals: [] }); await refreshMeta();
    keepScroll(showOptionsPage); editOption(key);
  }));
  const list = h(`<div class="card navlist"></div>`);
  for (const [k, v] of Object.entries(META.vocab).sort((a, b) => a[1].label.localeCompare(b[1].label))) {
    const row = h(`<button class="navrow"><span class="grow"><b>${esc(v.label)}</b><span class="small mute">${esc(v.vals.join(" · ") || "No choices yet")}</span></span><span class="mute">›</span></button>`);
    row.onclick = () => editOption(k);
    list.append(row);
  }
  view.append(list);
}
function editOption(key) {
  openSheet(META.vocab[key].label, body => {
    const used = META.movements.filter(m => m.option_keys.includes(key)).sort((a, b) => a.name.localeCompare(b.name));
    const v = META.vocab[key], redraw = () => keepScroll(showOptionsPage);
    body.append(h(`<label>All choices</label>`), nameList(v.vals, "New choice", async vals => { await saveVocab(key, vals); redraw(); },
      { used: v.used, confirm: (c, remove) => confirmDelete("choice", c, remove, null, `${v.label} choices`) }));
    if (v.used.length) body.append(h(`<p class="small mute" style="margin:0">Choices without an ✕ have been logged, so they can't be deleted. You can still take them off a move below.</p>`));
    body.append(h(`<label style="margin-top:14px">Moves that ask for it</label>`));
    if (!used.length) body.append(h(`<p class="small" style="margin:0">None yet. Turn it on for a move under Settings › Moves.</p>`));
    const list = h(`<div class="card navlist"></div>`);
    for (const m of used) {
      const row = h(`<button class="navrow"><span class="grow"><b>${esc(m.name)}</b><span class="small mute">${esc(choicesFor(m, key).join(" · ") || "No choices picked")}</span></span><span class="mute">›</span></button>`);
      row.onclick = () => editMovement(movement(m.id), null, { nested: true });
      list.append(row);
    }
    if (used.length) body.append(list);
    if (!v.used.length) {
      const del = h(`<p style="text-align:center;margin:10px 0 0"><button class="danger">Delete this option</button></p>`);
      del.querySelector("button").onclick = () => confirmDelete("option", v.label, `/api/option/${encodeURIComponent(key)}`, redraw);
      body.append(del);
    }
  });
}

let moveSearch = "";
function showMovesPage() {
  settingsPage("Moves", "Tap a move to edit it, or hide the ones you never do.");
  const top = h(`<div class="row" style="margin-bottom:10px"><input class="grow" type="search" placeholder="Search moves" aria-label="Search moves" value="${esc(moveSearch)}"><button>+ New</button></div>`);
  const lists = h(`<div></div>`);
  const refresh = () => keepScroll(showMovesPage);
  const draw = () => {
    lists.innerHTML = "";
    const q = moveSearch.trim().toLowerCase();
    const hit = m => !q || m.name.toLowerCase().includes(q) || exercisesOf(m.id).some(x => x.display_name.toLowerCase().includes(q));
    for (const g of META.groups) {
      const ms = META.movements.filter(m => m.muscle_group_id === g.id && hit(m)).sort((a, b) => a.hidden - b.hidden || b.times - a.times || a.name.localeCompare(b.name));
      if (!ms.length) continue;
      const card = h(`<details class="card navlist" ${q ? "open" : ""}><summary class="navrow">${bodyIcon(g.name, 26)}<span class="grow"><b>${esc(g.name)}</b><span class="small mute">${plural(ms.length, "move")}</span></span><span class="mute chev">›</span></summary></details>`);
      if (openGroups.has(g.id)) card.open = true;
      card.ontoggle = () => { if (!moveSearch.trim()) card.open ? openGroups.add(g.id) : openGroups.delete(g.id); };
      for (const m of ms) {
        const b = h(`<button class="navrow ${m.hidden ? "off" : ""}"><span class="grow">${esc(m.name)}</span><span class="small mute">${m.hidden ? "hidden" : m.times ? `${m.times}×` : "never"}</span><span class="mute">›</span></button>`);
        b.onclick = () => editMovement(m, refresh);
        card.append(b);
      }
      lists.append(card);
    }
    if (!lists.children.length) lists.append(h(`<p class="mute">No moves match “${esc(moveSearch)}”.</p>`));
  };
  top.querySelector("input").oninput = ev => { moveSearch = ev.target.value; draw(); };
  top.querySelector("button").onclick = () => editMovement({ name: moveSearch.trim(), muscle_group_id: null, option_keys: [], option_vals: {}, secondary_groups: [], description: "", kind: "strength" }, refresh);
  view.append(top, lists);
  draw();
}
const openGroups = new Set();   // body parts left open on the Moves page

// Edit or create a move. nested: open as a further step of the panel already on screen, and go back to it after saving.
function editMovement(orig, onSaved, { nested = false } = {}) {
  const m = { ...orig }, isNew = !m.id;
  const st = { keys: new Set(m.option_keys), vals: Object.fromEntries(m.option_keys.map(k => [k, new Set(choicesFor(m, k))])), sec: new Set(m.secondary_groups), hidden: !!m.hidden };
  const names = {}, had = new Set();
  for (const x of isNew ? [] : exercisesOf(m.id)) { names[x.mode] = x.display_name; had.add(x.mode); }
  const render = body => {
    const chips = (list, isOn, tap) => {
      const c = h(`<div class="chips"></div>`);
      for (const [k, l] of list) { const b = h(`<button class="chip ${isOn(k) ? "on" : ""}">${esc(l)}</button>`); b.onclick = () => tap(k); c.append(b); }
      return c;
    };
    const flip = (set, k) => { set.has(k) ? set.delete(k) : set.add(k); draw(); };
    const draw = () => {
      const more = body.querySelector("details")?.open;
      body.innerHTML = "";
      if (isNew) {
        const n = h(`<input value="${esc(m.name)}" placeholder="e.g. Hip Thrust" aria-label="Name">`); n.oninput = () => (m.name = n.value);
        body.append(h(`<label>Name</label>`), n, h(`<label>Main body part</label>`),
          chips(META.groups.map(g => [g.id, g.name]), k => m.muscle_group_id === k, k => { m.muscle_group_id = k; st.sec.delete(META.groups.find(g => g.id === k).name); draw(); }),
          h(`<label>What do you log?</label>`), chips(Object.entries(KINDS), k => m.kind === k, k => { m.kind = k; draw(); }));
      }
      body.append(h(`<label>Ways to do it</label>`), chips(META.modes.map(x => [x, x]), k => k in names, k => {
        if (had.has(k)) return toast(`${k} is already part of this move and can't be removed`, 2500);
        if (k in names) delete names[k]; else names[k] = m.name.trim();
        draw();
      }));
      // names per way: only worth showing once the move exists or has more than one way
      const modes = META.modes.filter(k => k in names);
      if (modes.length && (!isNew || modes.length > 1)) {
        body.append(h(`<label>Name shown in workouts</label>`));
        for (const mode of modes) {
          const r = h(`<div class="row" style="margin:3px 0"><span class="small mute" style="width:90px">${esc(mode)}</span><input class="grow" value="${esc(names[mode])}" placeholder="${esc(m.name)}" aria-label="${esc(mode)} name"></div>`);
          r.querySelector("input").oninput = ev => (names[mode] = ev.target.value);
          body.append(r);
        }
      }
      body.append(h(`<label>Details to ask for when logging</label>`),
        chips(Object.entries(META.vocab).sort((a, b) => a[1].label.localeCompare(b[1].label)).map(([k, v]) => [k, v.label]), k => st.keys.has(k), k => {
          // a yes/no option starts picked; otherwise you pick what fits this move
          if (!st.keys.has(k) && !st.vals[k]) st.vals[k] = new Set(META.vocab[k].vals.length === 1 ? META.vocab[k].vals : []);
          flip(st.keys, k);
        }));
      for (const [k, v] of Object.entries(META.vocab).filter(([k]) => st.keys.has(k)).sort((a, b) => a[1].label.localeCompare(b[1].label))) {
        const box = h(`<div class="addbox"><div class="small mute"><b>${esc(v.label)}</b> choices for this move</div></div>`);
        const c = chips(v.vals.map(x => [x, x]), x => st.vals[k].has(x), x => flip(st.vals[k], x));
        c.querySelectorAll(".chip").forEach(x => x.classList.add("sm"));
        box.append(c); body.append(box);
        addChip(c, "Add", `New choice for ${v.label.toLowerCase()}`, async n => { st.vals[k].add(await addVocabValue(k, n)); draw(); });
        c.lastElementChild.classList.add("sm");
      }
      const det = h(`<details class="more" ${more ? "open" : ""}><summary>More: description and other body parts</summary></details>`);
      const d = h(`<textarea rows="3" aria-label="Description">${esc(m.description)}</textarea>`); d.oninput = () => (m.description = d.value);
      det.append(h(`<label>Description</label>`), d, h(`<label>Also works</label>`),
        chips(META.groups.filter(g => g.id !== m.muscle_group_id).map(g => [g.name, g.name]), k => st.sec.has(k), k => flip(st.sec, k)));
      body.append(det);
      if (!isNew) {
        const hb = h(`<label class="row check"><input type="checkbox" ${st.hidden ? "checked" : ""}><span>Hide from the Add move list</span></label>`);
        hb.querySelector("input").onchange = ev => { st.hidden = ev.target.checked; };
        body.append(hb);
      }
      const save = h(`<button class="big" style="margin-top:14px">${isNew ? "Add move" : "Save"}</button>`);
      save.onclick = async () => {
        m.name = m.name.trim();
        if (!m.name) return toast("Give the move a name");
        if (isNew && META.movements.some(x => sameName(x.name, m.name))) return toast(`${m.name} already exists`);
        if (!m.muscle_group_id) return toast("Pick the main body part");
        if (!Object.keys(names).length) return toast("Pick at least one way to do it");
        const exercises = Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.trim() || m.name]));
        save.disabled = true;
        try {
          await api("POST", "/api/movement", { id: m.id, name: m.name, muscle_group: META.groups.find(g => g.id === m.muscle_group_id).name, kind: m.kind,
            option_keys: [...st.keys], option_vals: Object.fromEntries([...st.keys].map(k => [k, [...st.vals[k]]])), secondary_groups: [...st.sec], description: m.description, hidden: st.hidden, exercises });
          await refreshMeta();
        } catch (e) { save.disabled = false; return toast(e.message, 3000); }
        if (nested) { sheet.stack.pop(); drawSheet(); } else closeSheet();
        toast(isNew ? `Added ${m.name}` : "Saved");
        onSaved?.();
      };
      body.append(save);
      if (!isNew) {
        const times = movement(m.id).times;
        if (times) body.append(h(`<p class="small mute" style="text-align:center">Logged ${plural(times, "time")}, so it can't be deleted. Hide it instead and your past workouts stay as they are.</p>`));
        else {
          const del = h(`<p style="text-align:center;margin:10px 0 0"><button class="danger">Delete this move</button></p>`);
          del.querySelector("button").onclick = () => confirmDelete("move", m.name, `/api/movement/${m.id}`, () => {
            if (chartState.movement === m.id) chartState.movement = null;
            onSaved?.();
          });
          body.append(del);
        }
      }
    };
    draw();
  };
  (nested ? pushSheet : openSheet)(isNew ? "New move" : `Edit ${m.name}`, render);
}

route();

// ------------------------------------------------------------ phone-only version: works offline, and says when there's an update
if (window.WL_LOCAL && "serviceWorker" in navigator) (async () => {
  let reloading = false;
  const hadOne = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadOne && !reloading) { reloading = true; location.reload(); } });
  const reg = await navigator.serviceWorker.register("sw.js");
  const offer = () => { if (reg.waiting && navigator.serviceWorker.controller) actionToast("A new version is ready", "Update", async () => reg.waiting?.postMessage("use-new-version"), 20000); };
  offer();
  reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", offer));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) reg.update().catch(() => {}); });   // a Home Screen app can stay open for days
})().catch(() => {});   // without it the app still works, just not offline
