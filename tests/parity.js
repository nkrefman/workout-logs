"use strict";
// second half of parity.py: replay the requests on the phone engine and compare
const fs = require("fs"), path = require("path"), assert = require("assert");
const core = require("../static/local-core.js");
const { fresh, start, steps } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const byId = xs => [...xs].sort((a, b) => a.id - b.id);
// orders the server leaves open, and fields that hold the time of the request
function norm(url, x) {
  if (!x) return x;
  x = JSON.parse(JSON.stringify(x));
  if (url.startsWith("/api/meta")) { x.movements = byId(x.movements); x.exercises = byId(x.exercises); for (const b of x.brands) b.used_models.sort(); }
  if (url.startsWith("/api/combos")) x.sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
  if (url.startsWith("/api/export")) {
    delete x.exported_at; x.vocab.sort((a, b) => a.key < b.key ? -1 : 1);
    for (const k of ["groups", "movements", "exercises", "brands", "implements"]) x[k] = byId(x[k]);
    x.workouts.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id);
    for (const w of x.workouts) for (const e of w.entries) e.options = Object.fromEntries(Object.entries(e.options).sort());
  }
  if (url.startsWith("/api/history")) for (const k of ["secondary_groups", "option_keys", "option_vals"]) delete x.movement[k];   // text there, objects here; the page doesn't use them
  return x;
}
let bad = 0;
const report = (what, e) => { if (bad++ < 5) console.log(`DIFFERENT: ${what}\n${String(e.message).slice(0, 900)}\n`); };
const starter = JSON.parse(fs.readFileSync(path.join(__dirname, "../static/starter.json"), "utf8"));
try { assert.deepStrictEqual(norm("/api/export", core.exportLog(core.fresh(starter))), norm("/api/export", fresh)); } catch (e) { report("a new log", e); }
const st = core.fresh(starter);
core.importLog(st, start);
Object.assign(st.settings, start.settings);
let refused = 0;
for (const s of steps) {
  let got, err = null;
  const before = JSON.stringify(st);
  try { got = core.handle(st, s.method, s.url, s.body || {}); } catch (e) { err = e.message; Object.assign(st, JSON.parse(before), { rev: st.rev + 1 }); }
  if (s.error !== undefined || err !== null) {
    refused++;
    if ((s.error === undefined) !== (err === null)) report(`${s.method} ${s.url} ${JSON.stringify(s.body)}`, { message: `server: ${s.error ?? "accepted"} | phone: ${err ?? "accepted"}` });
    continue;
  }
  try { assert.deepStrictEqual(norm(s.url, got), norm(s.url, s.expect)); } catch (e) { report(`${s.method} ${s.url}`, e); }
}
console.log(bad ? `${bad} of ${steps.length} answers differ` : `all ${steps.length} answers match (${refused} refused by both)`);
process.exit(bad ? 1 : 0);
