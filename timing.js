// TEMPORARY: measures how fast this device draws every film. Loaded only when the page is opened with ?timing.
// Nothing is saved or sent; the result is text to copy. Remove this file and the two "timing" bits in index.html
// when the speed work is done.
window.startTiming = (app) => {
  "use strict";
  const { S, FILMS } = app, wait = (ms) => new Promise((r) => setTimeout(r, ms)), raf = () => new Promise((r) => requestAnimationFrame(r));
  const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], n1 = (v) => (v === undefined ? "-" : v.toFixed(v < 10 ? 1 : 0));
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;gap:12px;padding:calc(env(safe-area-inset-top) + 20px) 20px calc(env(safe-area-inset-bottom) + 20px);background:#ebe5d9e6;color:#17321b";
  box.innerHTML = '<b style="font-size:20px">Speed test</b><p style="margin:0" role="status"></p><textarea readonly hidden aria-label="Result" style="flex:1;min-height:0;width:100%;border:1px solid #17321b;background:#fffdf8;color:inherit;font:12px/1.4 ui-monospace,monospace;white-space:pre;-webkit-user-select:text;user-select:text"></textarea><button style="min-height:52px;border-radius:26px;background:#17321b;color:#fff;font-weight:600"></button>';
  document.body.append(box);
  const [, info, text, button] = box.children;
  info.textContent = "Draws all 23 films with the live camera, about 2 minutes. Point the phone at something with some detail and keep this page open. Your film and settings stay as they are.".replace("23", Object.keys(FILMS).length);
  button.textContent = "Start";

  const use = (id) => { S.film = id; S.left = FILMS[id].sheets; S.tune[id] = { amount: FILMS[id].start, contrast: 1.3 }; app.layout(); };
  // The film as the app runs it: calculation, pictures per second, and the longest time the screen stood still.
  async function live(id) {
    const calc = []; let first = 0, last = 0, freeze = 0, on = false;
    app.onPicture((ms) => { if (!on) return; calc.push(ms); last = performance.now(); first = first || last; });
    use(id); await wait(500); on = true;
    const t0 = performance.now();
    for (let prev = t0; performance.now() - t0 < 2200 || (calc.length < 3 && performance.now() - t0 < 8000);) { await raf(); const t = performance.now(); freeze = Math.max(freeze, t - prev); prev = t; }
    app.onPicture(null);
    return { calc: calc.length ? median(calc) : undefined, rate: calc.length > 1 ? (calc.length - 1) * 1000 / (last - first) : undefined, freeze };
  }
  // Painting is finished by the graphics chip after the app's own code is done, so paint often enough to fill it up.
  async function paint(paths, scale) {
    const cv = document.createElement("canvas"), c = cv.getContext("2d"), s = app.screen(), k = s.sc * s.dpr * scale;
    cv.width = innerWidth * s.dpr * scale; cv.height = innerHeight * s.dpr * scale;
    cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:99"; document.body.append(cv);
    c.fillStyle = "#ebe5d9"; c.fillRect(0, 0, cv.width, cv.height);
    let i = 0;
    const some = async (n) => { for (let j = 0; j < n; j++) { c.setTransform(k, 0, 0, k, s.x * s.dpr * scale + (i++ % 7) / 7, s.y * s.dpr * scale); app.ink(c, paths, app.film().inks, Math.max(0.3, 1 / k)); } await raf(); };
    await some(1); await some(1); await raf();
    const t = performance.now(); let n = 0;
    while (n < 24 && performance.now() - t < 1200) { await some(4); n += 4; }
    await raf(); await raf();
    const ms = (performance.now() - t) / n;
    cv.remove(); await wait(60);
    return ms;
  }
  // The same work in 1, 2 and 4 background threads at once: if the time stays the same, four inks can share the work.
  async function threads(id) {
    const src = await (await fetch("styles.js")).text(), url = URL.createObjectURL(new Blob([src + "\nonmessage = (e) => { const t = performance.now(); Plot.render(...e.data); postMessage(performance.now() - t); };"], { type: "text/javascript" }));
    use(id);
    const shot = app.grab(), job = [{ ...FILMS[id] }, shot, shot, { ...app.sheet() }, { ...S.tune[id] }, null], out = [];
    const all = Array.from({ length: 4 }, () => new Worker(url));
    const go = (k) => Promise.all(all.slice(0, k).map((w) => new Promise((ok, no) => { w.onmessage = ok; w.onerror = no; w.postMessage(job); })));
    try {
      await go(4); await go(4);
      for (const k of [1, 2, 4]) { const a = []; for (let i = 0; i < 3; i++) { const t = performance.now(); await go(k); a.push(performance.now() - t); } out.push(median(a)); }
    } finally { all.forEach((w) => w.terminate()); URL.revokeObjectURL(url); }
    return out;
  }
  async function measure() {
    const rows = [], ids = Object.keys(FILMS), heavy = ["duotone-cmyk-square10", "contour-cmyk-a4", "etch-cmyk-a4", "engrave-cmyk-a4", "tris-cmyk-a4"];
    const t0 = performance.now();
    if (!(await app.camera())) throw new Error("The camera did not start. Allow camera access for this page and reload.");
    await wait(1500);
    for (const [i, id] of ids.entries()) {
      info.textContent = `Film ${i + 1} of ${ids.length}. Keep this page open.`;
      const l = await live(id), g = [];
      let shot;
      for (let k = 0; k < 5; k++) { const t = performance.now(); shot = app.grab(); g.push(performance.now() - t); }
      const paths = app.plot(shot);
      rows.push([id, n1(l.calc), n1(l.rate), n1(l.freeze), n1(median(g)), n1(await paint(paths, 1)), heavy.includes(id) ? n1(await paint(paths, 0.5)) : "-", paths.reduce((s, p) => s + p.pts.length / 2, 0)]);
    }
    const par = [];
    for (const id of ["engrave-cmyk-a4", "growth-cmyk-a4", "contour-cmyk-a4"].filter((id) => FILMS[id])) {
      info.textContent = "Background threads. Keep this page open.";
      try { par.push([id, ...(await threads(id)).map(n1)]); } catch (e) { par.push([id, "failed", "-", "-"]); }
    }
    const table = (head, body) => { const w = head.map((h, c) => Math.max(...[head, ...body].map((r) => String(r[c]).length))); return [head, ...body].map((r) => r.map((v, c) => (c ? String(v).padStart(w[c]) : String(v).padEnd(w[c]))).join("  ")).join("\n"); };
    return [
      `plotterLens ${app.version}, speed test, ${Math.round((performance.now() - t0) / 1000)} s`,
      navigator.userAgent,
      `cores ${navigator.hardwareConcurrency}, screen ${innerWidth}x${innerHeight} at ${devicePixelRatio}`,
      "", "ms, except pics/s", table(["film", "calc", "pics/s", "freeze", "grab", "paint", "half-res", "points"], rows),
      "", "background threads at once, ms", table(["film", "1", "2", "4"], par)
    ].join("\n");
  }

  let state = "idle", hidden = false;
  document.addEventListener("visibilitychange", () => { if (document.hidden && state === "running") hidden = true; });
  button.addEventListener("click", async () => {
    if (state === "done") {
      try { await navigator.clipboard.writeText(text.value); button.textContent = "Copied"; }
      catch (e) { text.focus(); text.select(); button.textContent = "Select the text and copy it"; }
      return;
    }
    if (state !== "idle") return;
    state = "running"; button.hidden = true;
    const kept = JSON.stringify(S);
    try {
      text.value = await measure() + (hidden ? "\n\nThe page was hidden during the test, so some numbers are off." : "");
      text.hidden = false; info.textContent = "Done. Copy the result and send it. To go back to the camera, open the app as usual.";
      button.textContent = "Copy result"; state = "done";
    } catch (e) { info.textContent = e.message; button.textContent = "Start"; state = "idle"; }
    Object.assign(S, JSON.parse(kept));
    app.stop(); button.hidden = false;
  });
};
