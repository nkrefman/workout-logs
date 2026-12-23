"use strict";
// Phone-only version: keeps the log in this browser (IndexedDB) and answers requests with local-core.js.
// Every change is one database transaction: read the newest log, change it, save it. If anything fails, nothing is saved.
if (window.WL_LOCAL) (() => {
  let opening = null, state = null, starter = null;
  const open = () => opening ||= new Promise((ok, no) => {
    const r = indexedDB.open("workout-logs", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("log");
    r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); };
    r.onerror = () => { opening = null; no(new Error("This browser won't save data. Private browsing can cause that.")); };
  });
  const result = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const finished = tx => new Promise((ok, no) => {
    tx.oncomplete = ok;
    tx.onabort = tx.onerror = () => no(new Error(`Not saved: ${tx.error?.name === "QuotaExceededError" ? "this device is out of space" : tx.error?.message || "please try again"}`));
  });

  async function latest(store) {   // another tab may have changed the log since we last read it
    const rev = await result(store.get("rev"));
    if (rev === undefined) return state = WLCore.fresh(starter);
    if (!state || state.rev !== rev) state = JSON.parse(await result(store.get("state")));
    return state;
  }
  function save(store, st) { store.put(JSON.stringify(st), "state"); store.put(st.rev, "rev"); }

  async function request(method, url, body) {
    if (!starter) starter = await (await fetch("starter.json")).json();
    const db = await open(), write = method !== "GET", tx = db.transaction("log", write ? "readwrite" : "readonly"), store = tx.objectStore("log");
    const done = finished(tx);
    done.catch(() => {});
    if (!write) return WLCore.handle(await latest(store), method, url);
    let out;
    try {
      const st = await latest(store);
      if (url === "/api/import" && st.workouts.length) store.put(JSON.stringify(st), "before-restore");
      if (url === "/api/undo-import") {
        const old = await result(store.get("before-restore"));
        if (!old) throw new Error("There's nothing to go back to");
        const rev = st.rev + 1;
        state = { ...JSON.parse(old), rev };
        store.delete("before-restore");
        out = { ok: true };
      } else out = WLCore.handle(st, method, url, body);
      save(store, state);
    } catch (e) { state = null; try { tx.abort(); } catch (_) { /* already over */ } throw e; }
    try { await done; } catch (e) { state = null; throw e; }
    if (!persisted) { persisted = true; navigator.storage?.persist?.().catch(() => {}); }   // ask the browser not to clear the log when space runs low
    return out;
  }
  let persisted = false;
  window.WL_REQUEST = request;
})();
