// The drawing styles: a picture goes in, pen lines come out.
//
//   Plot.render(film, shot, areas, sheet, { amount, contrast }, focus) -> [{ pen, pts: [x0, y0, x1, y1, ...] }] in mm
//
// film has a style (a key of Plot.STYLES) and inks (a key of Plot.INKS). shot and areas are the same picture, areas
// always at live resolution: pens are picked from it, so a saved plot has the colors seen on screen.
// All styles except Bars and the color handling come from plotterLens by warderoid-ctrl.
const Plot = (() => {
  "use strict";
  const PEN = 0.3; // mm
  const MIN_RUN = 2; // mm: a line does not change pen for less than this
  const BLACK = 8 / 30; // contour in CMYK: black lines for every line of a color
  const TONE_PENS = [3, 1, 2, 3, 0]; // preferred pen for each tone step, lightest to darkest

  // Pens in the order they are plotted.
  const INKS = {
    cmyk: [["yellow", "#ffe600"], ["magenta", "#e6007e"], ["cyan", "#00a4e4"], ["black", "#1a1a1a"]],
    rgbk: [["black", "#000000"], ["red", "#e00000"], ["green", "#008c28"], ["blue", "#0032ff"]],
    bw: [["grey", "#8f8f8f"], ["black", "#000000"]],
    br: [["red", "#e00000"], ["black", "#000000"]],
    k: [["black", "#000000"]]
  };
  // draw: the generator, which numbers its own layers. bw: with two pens, the pen for each layer (without it, dark areas are
  // black and light ones grey or red). In CMYK a style is drawn once per ink. turn (degrees) and down (share of the spacing) keep
  // the inks from landing on top of each other; trim leaves out lines where an ink has nothing to print.
  const SCREEN = [0, 75, 15, 45];
  const STYLES = {
    contour: { name: "Contour" },
    engrave: { name: "Engrave", draw: genEngrave, bw: [1, 0, 1] },
    etch: { name: "Etch", draw: genEtch, bw: [1, 0, 1] },
    duotone: { name: "Duotone", draw: genDuotone, bw: [1, 0], turn: SCREEN },
    tris: { name: "Triangles", draw: genTris, bw: [0, 1], turn: SCREEN },
    blobs: { name: "Blobs", draw: genBlobs, bw: [1, 0] },
    technical: { name: "Technical", draw: genTechnical, bw: [1, 0, 0] },
    spiral: { name: "Spiral", draw: genSpiral, turn: [0, 90, 180, 270], trim: true },
    ridges: { name: "Ridges", draw: genRidges, down: 0.25, trim: true },
    growth: { name: "Growth", draw: genGrowth, turn: SCREEN },
    bars: { name: "Bars", draw: genBars }
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // What is being drawn right now. The generators read the tone through D(x, y).
  let sheet = null, dark = null, gw = 0, gh = 0, spacing = 3, focus = null, beside = 0, fieldCache = null;

  function render(film, shot, areas, onSheet, { amount, contrast }, focalPoint) {
    sheet = onSheet; focus = focalPoint;
    const style = STYLES[film.style], contour = film.style === "contour";
    if (film.inks === "cmyk") {
      const inks = separate(shot, contrast);
      return contour ? colorContours(inks, shot.w, shot.h, amount) : inks.flatMap((ink, pen) => drawInk(style, ink, shot.w, shot.h, amount, pen));
    }
    const tone = darkness(shot.gray, contrast);
    let lines;
    if (contour) {
      const F = boxBlur(boxBlur(tone, shot.w, shot.h, 1), shot.w, shot.h, 1);
      if (focus) hill(F, shot.w, shot.h, 1);
      lines = isoMulti(F, shot.w, shot.h, steps(amount)).flat().map((pts) => ({ pts }));
    } else lines = run(style, tone, shot.w, shot.h, sheet, amount, focus && { x: sheet.mx + focus.x * sheet.dw, y: sheet.my + focus.y * sheet.dh }, 0);
    if (INKS[film.inks].length === 1) return lines.map(({ pts }) => ({ pen: 0, pts }));
    const two = INKS[film.inks].length === 2;
    if (two && style.bw) return lines.map((p) => ({ pen: style.bw[p.layer], pts: p.pts }));
    const map = darkness(areas.gray, contrast);
    return colour(lines.map((p) => p.pts), two ? shadeMap(map, areas.w, areas.h) : penMap(map, areas.w, areas.h));
  }

  // ---------------- picture -> tone ----------------
  // Darkness 0..1, stretched to the picture's own range before contrast is applied.
  function darkness(gray, contrast) {
    const n = gray.length, hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) hist[Math.min(255, (gray[i] * 255) | 0)]++;
    let lo = 0, hi = 255;
    for (let k = 0, acc = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * 0.02) { lo = k; break; } }
    for (let k = 255, acc = 0; k >= 0; k--) { acc += hist[k]; if (acc >= n * 0.02) { hi = k; break; } }
    lo /= 255; hi /= 255;
    const rng = Math.max(hi - lo, 0.08), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = 1 - clamp(((gray[i] - lo) / rng - 0.5) * contrast + 0.5, 0, 1);
    return out;
  }
  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[y * w + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) { tmp[y * w + x] = acc / k; acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) { out[y * w + x] = acc / k; acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
    }
    return out;
  }
  // Split the picture into yellow, magenta, cyan and black ink, each 0..1.
  function separate({ px, w, h }, contrast) {
    const n = w * h, F = [0, 1, 2, 3].map(() => new Float32Array(n)), hist = new Uint32Array(256);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const top = Math.max(px[j], px[j + 1], px[j + 2]); // what all three inks share is printed in black instead
      F[3][i] = top / 255;
      for (let c = 0; c < 3; c++) { const v = top - px[j + 2 - c]; F[c][i] = v / 255; hist[v]++; }
    }
    // One stretch for all three colors, so a strong color stays stronger than a weak one.
    let hi = 255;
    for (let acc = 0; hi > 20; hi--) { acc += hist[hi]; if (acc >= 3 * n * 0.015) break; }
    const gain = 255 / hi * contrast / 1.3;
    return F.map((f, pen) => (pen === 3 ? darkness(f, contrast) : f.map((v) => Math.min(1, v * gain))));
  }

  // ---------------- contour: lines of equal tone ----------------
  const blackLines = (levels) => Math.max(1, Math.round(levels * BLACK));
  const steps = (n) => Array.from({ length: n }, (_, k) => (k + 1) / (n + 1));
  // Blend the tone into a hill at the focal point, so contours ring around it.
  function hill(F, w, h, top) {
    const { dw, dh } = sheet, R = 0.56 * Math.min(dw, dh);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const t = Math.hypot(((i + 0.5) / w - focus.x) * dw, ((j + 0.5) / h - focus.y) * dh) / R;
      const a = 0.85 * Math.exp(-t * t * 1.2), c = j * w + i;
      F[c] = F[c] * (1 - a) + top * (1 - t) * a;
    }
  }
  function colorContours(inks, w, h, levels) {
    const soft = Math.max(1, Math.round(Math.min(w, h) / 160)), out = [];
    const shortest = 0.04 * Math.min(sheet.dw, sheet.dh); // mm: leave out specks
    inks.forEach((ink, pen) => {
      const black = pen === 3, r = black ? 1 : soft, B = boxBlur(boxBlur(ink, w, h, r), w, h, r);
      if (focus) { // the rings take the color of what is under the focal point
        const at = B[Math.min(h - 1, (focus.y * h) | 0) * w + Math.min(w - 1, (focus.x * w) | 0)];
        hill(B, w, h, black ? Math.max(at, 0.4) : at);
      }
      for (const pts of isoMulti(B, w, h, steps(black ? blackLines(levels) : levels)).flat()) {
        let len = 0;
        for (let i = 2; i < pts.length && len < shortest; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
        if (len >= shortest) out.push({ pen, pts });
      }
    });
    return out;
  }
  // Marching squares for all levels in one pass.
  function isoMulti(F, w, h, levels) {
    const L = levels.length, V0 = w * h, segs = levels.map(() => []);
    const lv0 = levels[0], lvN = levels[L - 1];
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = F[j * w + i], b = F[j * w + i + 1], c = F[(j + 1) * w + i + 1], d = F[(j + 1) * w + i];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      if (hi <= lv0 || lo > lvN) continue;
      let k0 = 0, k1 = L; // first level >= lo
      while (k0 < k1) { const m = (k0 + k1) >> 1; if (levels[m] < lo) k0 = m + 1; else k1 = m; }
      for (let k = k0; k < L && levels[k] < hi; k++) {
        const lv = levels[k], sg = segs[k];
        const idx = (a > lv ? 1 : 0) | (b > lv ? 2 : 0) | (c > lv ? 4 : 0) | (d > lv ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        const t = (p, q) => (q === p ? 0.5 : (lv - p) / (q - p));
        const T = () => [j * w + i, i + t(a, b), j];
        const R = () => [V0 + j * w + i + 1, i + 1, j + t(b, c)];
        const Bo = () => [(j + 1) * w + i, i + t(d, c), j + 1];
        const Lf = () => [V0 + j * w + i, i, j + t(a, d)];
        switch (idx) {
          case 1: case 14: sg.push(Lf(), T()); break;
          case 2: case 13: sg.push(T(), R()); break;
          case 3: case 12: sg.push(Lf(), R()); break;
          case 4: case 11: sg.push(R(), Bo()); break;
          case 5: sg.push(Lf(), T(), R(), Bo()); break;
          case 6: case 9: sg.push(T(), Bo()); break;
          case 7: case 8: sg.push(Lf(), Bo()); break;
          case 10: sg.push(T(), R(), Lf(), Bo()); break;
        }
      }
    }
    return segs.map((sg) => chainSegs(sg, w, h));
  }
  // Join segments that share an edge into continuous lines (fewer pen lifts).
  function chainSegs(segs, w, h) {
    const n = segs.length / 2, byKey = new Map();
    for (let s = 0; s < n; s++) for (const e of [segs[2 * s], segs[2 * s + 1]]) { const l = byKey.get(e[0]); if (l) l.push(s); else byKey.set(e[0], [s]); }
    const used = new Uint8Array(n), out = [];
    for (let s0 = 0; s0 < n; s0++) {
      if (used[s0]) continue;
      used[s0] = 1;
      const chain = [segs[2 * s0], segs[2 * s0 + 1]];
      for (let pass = 0; pass < 2; pass++) {
        for (;;) {
          const end = chain[chain.length - 1];
          let nxt = -1;
          for (const s of byKey.get(end[0])) if (!used[s]) { nxt = s; break; }
          if (nxt < 0) break;
          used[nxt] = 1;
          const p = segs[2 * nxt], q = segs[2 * nxt + 1];
          chain.push(p[0] === end[0] ? q : p);
        }
        chain.reverse();
      }
      const pts = [];
      for (const p of chain) pts.push(sheet.mx + (p[1] + 0.5) / w * sheet.dw, sheet.my + (p[2] + 0.5) / h * sheet.dh);
      if (pts.length >= 6) out.push(pts);
    }
    return out;
  }
  // ---------------- pens: the picture is split into areas of similar tone, one pen per area ----------------
  // Each connected area of one tone step is a patch, and small patches fold into the neighbour they share
  // most edge with. Patches take their tone's preferred pen, or the next free one if a touching patch has it.
  function penMap(dark, w, h) {
    const n = w * h, L = TONE_PENS.length, N = 4, minA = n * 0.0026;
    const a = boxBlur(boxBlur(dark, w, h, 2), w, h, 2), q = new Uint8Array(n);
    for (let i = 0; i < n; i++) q[i] = clamp(Math.floor(a[i] * L), 0, L - 1);
    const lab = new Int32Array(n).fill(-1), size = [], tone = [], stack = [];
    for (let i = 0; i < n; i++) {
      if (lab[i] >= 0) continue;
      const id = size.length, v = q[i];
      let cnt = 0; lab[i] = id; stack.push(i);
      const visit = (j) => { if (lab[j] < 0 && q[j] === v) { lab[j] = id; stack.push(j); } };
      while (stack.length) {
        const j = stack.pop(), x = j % w; cnt++;
        if (x > 0) visit(j - 1);
        if (x < w - 1) visit(j + 1);
        if (j >= w) visit(j - w);
        if (j + w < n) visit(j + w);
      }
      size.push(cnt); tone.push(v);
    }
    const R = size.length, par = Int32Array.from(size, (_, k) => k), sz = size.slice();
    const find = (k) => { while (par[k] !== k) { par[k] = par[par[k]]; k = par[k]; } return k; };
    const adj = size.map(() => new Map()); // neighbouring patch -> length of the shared edge
    const edge = (u, v) => { if (u !== v) { adj[u].set(v, (adj[u].get(v) || 0) + 1); adj[v].set(u, (adj[v].get(u) || 0) + 1); } };
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      if (x < w - 1) edge(lab[i], lab[i + 1]);
      if (y < h - 1) edge(lab[i], lab[i + w]);
    }
    const ids = size.map((_, k) => k);
    for (const k of ids.slice().sort((u, v) => size[u] - size[v])) { // fold small patches away, smallest first
      const root = find(k);
      if (sz[root] >= minA) continue;
      const tally = new Map();
      let best = -1, most = 0;
      for (const [o, c] of adj[k]) {
        const ro = find(o); if (ro === root) continue;
        const t = (tally.get(ro) || 0) + c; tally.set(ro, t);
        if (t > most) { most = t; best = ro; }
      }
      if (best >= 0) { par[root] = best; sz[best] += sz[root]; }
    }
    const near = size.map(() => new Set());
    adj.forEach((m, u) => { for (const v of m.keys()) if (find(u) !== find(v)) near[find(u)].add(find(v)); });
    const pen = new Int8Array(R).fill(-1);
    for (const k of ids.filter((k) => find(k) === k).sort((u, v) => sz[v] - sz[u])) { // largest first
      const taken = new Set([...near[k]].map((o) => pen[o])), pref = TONE_PENS[tone[k]];
      pen[k] = pref;
      for (let c = 0; c < N; c++) if (!taken.has((pref + c) % N)) { pen[k] = (pref + c) % N; break; }
    }
    // Pen at a point in mm. The edge between two areas is where the smooth tone passes from one step to the
    // next, not the side of a grid cell: of the four cells around the point, take the one whose step fits best.
    const { dw, dh, mx, my } = sheet;
    return (x, y) => {
      const u = clamp((x - mx) / dw * w - 0.5, 0, w - 1), v = clamp((y - my) / dh * h - 0.5, 0, h - 1);
      const i0 = Math.min(u | 0, w - 2), j0 = Math.min(v | 0, h - 2), fu = u - i0, fv = v - j0, c = j0 * w + i0;
      const cells = [c, c + 1, c + w, c + w + 1], near = [(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv];
      const t = (a[c] * near[0] + a[c + 1] * near[1] + a[c + w] * near[2] + a[c + w + 1] * near[3]) * L;
      let best = 0, miss = Infinity;
      for (let k = 0; k < 4; k++) {
        const m = Math.max(q[cells[k]] - t, t - q[cells[k]] - 1, 0);
        if (m < miss - 1e-9 || (m < miss + 1e-9 && near[k] > near[best])) { miss = m; best = k; }
      }
      return pen[find(lab[cells[best]])];
    };
  }
  // A line that stays (mostly) in one pen's areas keeps that pen; one that crosses areas is cut at the edge.
  function colour(lines, penAt) {
    const step = 0.5, out = [];
    for (const q of lines) {
      const pens = [penAt(q[0], q[1])], xy = [q[0], q[1]], count = [0, 0, 0, 0]; // the line in short steps
      for (let i = 2; i < q.length; i += 2) {
        const ax = q[i - 2], ay = q[i - 1], dx = q[i] - ax, dy = q[i + 1] - ay, m = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step));
        for (let k = 1; k <= m; k++) { const x = ax + dx * k / m, y = ay + dy * k / m; xy.push(x, y); pens.push(penAt(x, y)); }
      }
      for (const p of pens) count[p]++;
      const top = count.indexOf(Math.max(...count));
      if (count[top] >= pens.length * 0.8) { out.push({ pen: top, pts: q }); continue; }
      const runs = []; // [first step, pen, length in mm]
      for (let i = 0; i < pens.length; i++) {
        const last = runs[runs.length - 1], d = i ? Math.hypot(xy[2 * i] - xy[2 * i - 2], xy[2 * i + 1] - xy[2 * i - 1]) : 0;
        if (last && last[1] === pens[i]) last[2] += d; else runs.push([i, pens[i], d]);
      }
      const kept = []; // short runs carry on in the pen before them
      for (const r of runs) {
        const last = kept[kept.length - 1];
        if (last && (r[2] < MIN_RUN || r[1] === last[1])) last[2] += r[2];
        else if (last && last[2] < MIN_RUN) { last[1] = r[1]; last[2] += r[2]; } // a short start joins what follows
        else kept.push(r);
      }
      kept.forEach(([from, pen], k) => {
        const to = k + 1 < kept.length ? kept[k + 1][0] : pens.length;
        const pts = xy.slice(Math.max(0, from - 1) * 2, to * 2); // start where the last piece ended, so there is no gap
        if (pts.length >= 4) out.push({ pen, pts });
      });
    }
    return out;
  }
  // Black and grey: which side of the middle tone a point is on.
  function shadeMap(tone, w, h) {
    const a = boxBlur(boxBlur(tone, w, h, 3), w, h, 3), { mx, my, dw, dh } = sheet;
    return (x, y) => (a[clamp(Math.floor((y - my) / dh * h), 0, h - 1) * w + clamp(Math.floor((x - mx) / dw * w), 0, w - 1)] > 0.5 ? 1 : 0);
  }

  // ---------------- running a generator ----------------
  // d is the area it draws in, f the focal point in mm.
  let area = null, focalMm = null;
  function run(style, tone, w, h, d, amount, f, shift) {
    const own = sheet;
    area = sheet = d; dark = tone; gw = w; gh = h; spacing = amount; focalMm = f; beside = shift; fieldCache = null;
    try {
      const out = [], over = (q) => { for (let i = 0; i < q.length; i += 2) if (!inside(d, q[i], q[i + 1])) return true; return false; };
      for (const { layer, pts } of style.draw(d)) {
        if (pts.length < 4) continue;
        const cut = [];
        if (over(pts)) cutToSheet(pts, cut); else cut.push(pts); // a few strokes reach past the margin
        for (const q of cut) out.push({ layer, pts: q });
      }
      return out;
    }
    finally { sheet = own; }
  }
  // One ink of a CMYK plot. A turned or shifted ink is drawn on a larger sheet that covers the real one, then
  // turned back and cut to size.
  function drawInk(style, ink, w, h, amount, pen) {
    const d = sheet, tone = pen === 3 ? ink : boxBlur(ink, w, h, 1), t = (style.turn ? style.turn[pen] : 0) * Math.PI / 180, down = (style.down || 0) * pen * amount;
    const at = focus && [d.mx + focus.x * d.dw, d.my + focus.y * d.dh];
    let lines;
    if (!t && !down) lines = run(style, tone, w, h, d, amount, at && { x: at[0], y: at[1] }, pen / 4).map((p) => p.pts);
    else {
      const c = Math.cos(t), s = Math.sin(t), pad = 2 * down + (t ? 6 : 0), edge = 10;
      const bw = d.dw * Math.abs(c) + d.dh * Math.abs(s) + pad, bh = d.dw * Math.abs(s) + d.dh * Math.abs(c) + pad;
      const cx = d.mx + d.dw / 2, cy = d.my + d.dh / 2 + down, ox = edge + bw / 2, oy = edge + bh / 2;
      const back = (x, y) => [cx + (x - ox) * c - (y - oy) * s, cy + (x - ox) * s + (y - oy) * c];
      const w2 = Math.round(bw * w / d.dw), h2 = Math.round(bh * w / d.dw), big = new Float32Array(w2 * h2);
      for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) {
        const [x, y] = back(edge + (i + 0.5) / w2 * bw, edge + (j + 0.5) / h2 * bh);
        big[j * w2 + i] = tone[clamp(Math.floor((y - d.my) / d.dh * h), 0, h - 1) * w + clamp(Math.floor((x - d.mx) / d.dw * w), 0, w - 1)];
      }
      const f = at && { x: ox + (at[0] - cx) * c + (at[1] - cy) * s, y: oy - (at[0] - cx) * s + (at[1] - cy) * c };
      lines = [];
      for (const { pts } of run(style, big, w2, h2, { W: bw + 2 * edge, H: bh + 2 * edge, mx: edge, my: edge, dw: bw, dh: bh }, amount, f, pen / 4)) {
        const q = [];
        for (let i = 0; i < pts.length; i += 2) q.push(...back(pts[i], pts[i + 1]));
        cutToSheet(q, lines);
      }
    }
    if (style.trim) lines = trim(lines, boxBlur(tone, w, h, 2), w, h);
    return lines.map((pts) => ({ pen, pts }));
  }
  function cutToSheet(q, out) {
    const { mx, my, dw, dh } = sheet, X1 = mx + dw, Y1 = my + dh;
    let cur = [];
    const flush = () => { if (cur.length >= 4) out.push(cur); cur = []; };
    for (let i = 2; i < q.length; i += 2) {
      const ax = q[i - 2], ay = q[i - 1], dx = q[i] - ax, dy = q[i + 1] - ay;
      let a = 0, b = 1; // the part of this step that is on the sheet
      for (const [p, r] of [[-dx, ax - mx], [dx, X1 - ax], [-dy, ay - my], [dy, Y1 - ay]]) {
        if (p === 0) { if (r < 0) b = -1; } else if (p < 0) a = Math.max(a, r / p); else b = Math.min(b, r / p);
      }
      if (a > b) { flush(); continue; }
      if (a > 0 || !cur.length) { flush(); cur = [ax + dx * a, ay + dy * a]; }
      cur.push(ax + dx * b, ay + dy * b);
      if (b < 1) flush();
    }
    flush();
  }
  function trim(lines, tone, w, h) {
    const { mx, my, dw, dh } = sheet, out = [];
    const on = (x, y) => tone[clamp(Math.floor((y - my) / dh * h), 0, h - 1) * w + clamp(Math.floor((x - mx) / dw * w), 0, w - 1)] >= 0.1;
    for (const q of lines) {
      let cur = [];
      const flush = () => { if (cur.length >= 6) out.push(cur); cur = []; };
      for (let i = 2; i < q.length; i += 2) {
        const ax = q[i - 2], ay = q[i - 1], dx = q[i] - ax, dy = q[i + 1] - ay, n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
        for (let k = 0; k < n; k++) {
          if (!on(ax + dx * (k + 0.5) / n, ay + dy * (k + 0.5) / n)) { flush(); continue; }
          if (!cur.length) cur = [ax + dx * k / n, ay + dy * k / n];
          cur.push(ax + dx * (k + 1) / n, ay + dy * (k + 1) / n);
        }
      }
      flush();
    }
    return out;
  }

  // ---------------- shared by the generators ----------------
  const isoLines = (F, w, h, level) => isoMulti(F, w, h, [level])[0];
  const inside = (d, x, y) => x >= d.mx && x <= d.mx + d.dw && y >= d.my && y <= d.my + d.dh;
  const rev = (p) => { const r = []; for (let k = p.length - 2; k >= 0; k -= 2) r.push(p[k], p[k + 1]); return r; };
  const D = (x, y) => sampleArr(dark, x, y);
  function sampleArr(arr, x, y) {
    const u = clamp((x - area.mx) / area.dw * gw - 0.5, 0, gw - 1), v = clamp((y - area.my) / area.dh * gh - 0.5, 0, gh - 1);
    const i0 = u | 0, j0 = v | 0, i1 = Math.min(i0 + 1, gw - 1), j1 = Math.min(j0 + 1, gh - 1), fu = u - i0, fv = v - j0;
    return (arr[j0 * gw + i0] * (1 - fu) + arr[j0 * gw + i1] * fu) * (1 - fv) + (arr[j1 * gw + i0] * (1 - fu) + arr[j1 * gw + i1] * fu) * fv;
  }
  function fields() { return fieldCache || (fieldCache = { B: boxBlur(boxBlur(dark, gw, gh, 1), gw, gh, 1) }); }
  function blobField() { const f = fields(); return f.BB || (f.BB = boxBlur(boxBlur(f.B, gw, gh, 2), gw, gh, 2)); }
  // The focal point with the radius it reaches, and how strongly it acts at a distance.
  const focal = () => focalMm && { x: focalMm.x, y: focalMm.y, R: 0.4 * Math.min(area.dw, area.dh) };
  const fall = (f, x, y) => Math.exp(-((x - f.x) * (x - f.x) + (y - f.y) * (y - f.y)) / (f.R * f.R));
  const centreOf = (d) => (focalMm ? [focalMm.x, focalMm.y] : [d.mx + d.dw / 2, d.my + d.dh / 2]);
  const maxRFrom = (d, cx, cy) => Math.max(...[[d.mx, d.my], [d.mx + d.dw, d.my], [d.mx, d.my + d.dh], [d.mx + d.dw, d.my + d.dh]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
  const toneStep = (dk) => clamp(spacing * 0.5 * (1.8 - 1.4 * dk), PEN * 1.4, 40); // hatch step inside a shape
  const ring = (X, Y) => { const p = []; for (let i = 0; i <= X.length; i++) p.push(X[i % X.length], Y[i % X.length]); return p; };
  const focusDk = (f, x, y, w) => { const dk = D(x, y); return f ? clamp(dk + w * fall(f, x, y), 0, 1) : dk; };
  const allIn = (d, X, Y) => X.every((x, i) => inside(d, x, Y[i]));
  const hash = (i, j) => {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  function traceRuns(at, q0, q1, step, ok) {
    const runs = []; let cur = [], prevQ = null, prevIn = false;
    const edge = (qa, qb) => { // qa is inside, qb is outside
      for (let k = 0; k < 7; k++) { const qm = (qa + qb) / 2, p = at(qm); if (ok(p[0], p[1])) qa = qm; else qb = qm; }
      return at(qa);
    };
    for (let q = q0; ; q += step) {
      const last = q >= q1; if (last) q = q1;
      const p = at(q), isIn = ok(p[0], p[1]);
      if (isIn) {
        if (!prevIn && prevQ !== null) { const e = edge(q, prevQ); cur.push(e[0], e[1]); }
        cur.push(p[0], p[1]);
      } else if (prevIn) {
        const e = edge(prevQ, q); cur.push(e[0], e[1]);
        if (cur.length >= 4) runs.push(cur); cur = [];
      }
      prevQ = q; prevIn = isIn;
      if (last) break;
    }
    if (cur.length >= 4) runs.push(cur);
    return runs;
  }

  function radialLines(d, f, spacing, test, layer, out, offset) {
    const maxR = maxRFrom(d, f.x, f.y), step = Math.max(0.35, spacing * 0.2);
    const N = Math.max(24, Math.round(2 * Math.PI * maxR * 0.35 / spacing));
    for (let q = 0; q < N; q++) {
      const a = (q + (offset || 0)) / N * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const segs = traceRuns((r) => [f.x + c * r, f.y + sn * r], 0, maxR, step, (x, y) => inside(d, x, y) && test(x, y));
      if (q % 2) { segs.reverse(); segs.forEach((p) => out.push({ layer, h: 1, pts: rev(p) })); } else segs.forEach((p) => out.push({ layer, h: 1, pts: p }));
    }
  }

  function ringLines(d, f, spacing, test, layer, out, phase) {
    const maxR = maxRFrom(d, f.x, f.y), ds = Math.max(0.35, spacing * 0.2);
    for (let k = 0, r = spacing * (1 + (phase || 0)); r <= maxR; k++, r += spacing) {
      const N = Math.max(12, Math.ceil(2 * Math.PI * r / ds)), dir = k % 2 ? 1 : -1, a0 = k % 2 ? 0 : Math.PI * 2;
      traceRuns((u) => { const a = a0 + dir * u; return [f.x + r * Math.cos(a), f.y + r * Math.sin(a)]; }, 0, Math.PI * 2, Math.PI * 2 / N, (x, y) => inside(d, x, y) && test(x, y))
        .forEach((pts) => out.push({ layer, h: 1, pts }));
    }
  }

  function engField() { // smoothed structure tensor of the tone: gives a calm direction that wraps around forms
    const F = fields();
    if (F.ET) return F.ET;
    const B = F.B, n = gw * gh, xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n);
    let tr = 0;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const c = j * gw + i;
      const gx = (B[j * gw + Math.min(i + 1, gw - 1)] - B[j * gw + Math.max(i - 1, 0)]) / 2;
      const gy = (B[Math.min(j + 1, gh - 1) * gw + i] - B[Math.max(j - 1, 0) * gw + i]) / 2;
      xx[c] = gx * gx; xy[c] = gx * gy; yy[c] = gy * gy; tr += xx[c] + yy[c];
    }
    const r = Math.max(2, Math.round(gw / 45)), bl = (A) => boxBlur(boxBlur(boxBlur(A, gw, gh, r), gw, gh, r), gw, gh, r);
    const ET = { xx: bl(xx), xy: bl(xy), yy: bl(yy) };
    // a little bias towards the classic engraver's diagonal, so flat areas get calm parallel lines
    const g = (-35 + 90) * Math.PI / 180, bias = 0.12 * tr / n + 1e-9, cg = Math.cos(g), sg = Math.sin(g);
    for (let c = 0; c < n; c++) { ET.xx[c] += bias * cg * cg; ET.xy[c] += bias * cg * sg; ET.yy[c] += bias * sg * sg; }
    return (F.ET = ET);
  }

  function cellGrid(d, s, fn) {
    const cols = Math.max(1, Math.floor(d.dw / s)), rows = Math.max(1, Math.floor(d.dh / s));
    const ox = d.mx + (d.dw - cols * s) / 2 + s / 2, oy = d.my + (d.dh - rows * s) / 2 + s / 2;
    for (let j = 0; j < rows; j++) for (let k = 0; k < cols; k++) { const i = j % 2 ? cols - 1 - k : k; fn(ox + i * s, oy + j * s, i, j); }
  }

  function circ(cx, cy, r, n) {
    const p = [];
    for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    return p;
  }

  function hatchWhere(d, angle, spacing, test, layer, out, phase) {
    const step = Math.max(0.35, spacing * 0.2), diag = Math.hypot(d.dw, d.dh);
    const cx = d.mx + d.dw / 2, cy = d.my + d.dh / 2, c = Math.cos(angle), s = Math.sin(angle);
    let idx = 0;
    for (let t = -diag / 2 + (phase || 0); t <= diag / 2; t += spacing) {
      const ox = cx - s * t, oy = cy + c * t;
      const segs = traceRuns((q) => [ox + c * q, oy + s * q], -diag / 2, diag / 2, step, (x, y) => inside(d, x, y) && test(x, y));
      const flip = idx++ % 2;
      if (flip) segs.reverse();
      segs.forEach((p) => out.push({ layer, h: 1, pts: flip ? rev(p) : p }));
    }
  }
  function pull(f, x, y, amount) {
    const dx = f.x - x, dy = f.y - y, r = Math.hypot(dx, dy) || 1e-6;
    let m = amount * fall(f, x, y);
    if (m > r * 0.9) m = r * 0.9; // never overshoot the point
    return [x + dx / r * m, y + dy / r * m];
  }
  // Offset a line sideways by dist (mm), for drawing heavier lines with extra passes.
  function offsetPoly(pts, dist) {
    const n = pts.length / 2, o = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = pts[2 * b] - pts[2 * a], ty = pts[2 * b + 1] - pts[2 * a + 1];
      const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      o.push(pts[2 * i] - ty * dist, pts[2 * i + 1] + tx * dist);
    }
    return o;
  }
  function scanFill(X, Y, ang, step, layer, out, flip) {
    const ca = Math.cos(ang), sa = Math.sin(ang), m = X.length, U = new Array(m), V = new Array(m);
    let vmin = Infinity, vmax = -Infinity;
    for (let i = 0; i < m; i++) { U[i] = X[i] * ca + Y[i] * sa; V[i] = -X[i] * sa + Y[i] * ca; if (V[i] < vmin) vmin = V[i]; if (V[i] > vmax) vmax = V[i]; }
    let n = 0;
    for (let v = Math.ceil(vmin / step) * step; v <= vmax && n < 400; v += step, n++) {
      const hits = [];
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m, a = V[i] - v, b = V[j] - v;
        if ((a <= 0) !== (b <= 0)) hits.push(U[i] + (U[j] - U[i]) * (a / (a - b)));
      }
      hits.sort((p, q) => p - q);
      for (let h = 0; h + 1 < hits.length; h += 2) {
        if (hits[h + 1] - hits[h] < PEN) continue;
        const u0 = hits[h], u1 = hits[h + 1], pts = [u0 * ca - v * sa, u0 * sa + v * ca, u1 * ca - v * sa, u1 * sa + v * ca];
        out.push({ layer, h: 1, pts: ((n + (flip ? 1 : 0)) % 2) ? rev(pts) : pts });
      }
    }
  }

  // ---------------- spiral: one line from the middle outwards, waving more where it is dark ----------------
  function genSpiral(d) {
    const [cx, cy] = centreOf(d), p = spacing, ds = Math.max(0.3, p * 0.14), fq = 3.5 / p, maxR = maxRFrom(d, cx, cy), out = [];
    let th = 0.001, ph = 0, cur = [];
    for (let guard = 0; guard < 4e6; guard++) {
      const r = p * th / (2 * Math.PI);
      if (r > maxR) break;
      const x = cx + r * Math.cos(th), y = cy + r * Math.sin(th);
      if (inside(d, x, y)) {
        const dk = D(x, y);
        ph += ds * fq * (0.9 + dk * 3.2);
        const rr = r + Math.sin(ph) * p * 0.5 * dk * 1.15;
        cur.push(clamp(cx + rr * Math.cos(th), d.mx, d.mx + d.dw), clamp(cy + rr * Math.sin(th), d.my, d.my + d.dh));
      } else if (cur.length) { out.push({ layer: 0, pts: cur }); cur = []; }
      th += ds / Math.max(r, 0.5);
    }
    if (cur.length) out.push({ layer: 0, pts: cur });
    return out;
  }

  // ---------------- engrave: an etching built from outlines, form-following hatch, cross-hatch and dots ----------------
  // Evenly spaced streamlines. dir(x, y) gives an angle (radians, lines are unsigned), sep(x, y) the spacing
  // there (0 = no lines).
  function streamHatch(d, dir, sep, minSep, layer, out, budget) {
    const cs = minSep, cols = Math.ceil(d.dw / cs) + 1, rows = Math.ceil(d.dh / cs) + 1;
    const head = new Int32Array(cols * rows).fill(-1), PX = [], PY = [], NX = [];
    const cellOf = (x, y) => clamp(Math.floor((y - d.my) / cs), 0, rows - 1) * cols + clamp(Math.floor((x - d.mx) / cs), 0, cols - 1);
    const near = (x, y, r) => {
      const ci = Math.floor((x - d.mx) / cs), cj = Math.floor((y - d.my) / cs), k = Math.ceil(r / cs), r2 = r * r;
      for (let j = Math.max(0, cj - k); j <= Math.min(rows - 1, cj + k); j++) for (let i = Math.max(0, ci - k); i <= Math.min(cols - 1, ci + k); i++)
        for (let q = head[j * cols + i]; q >= 0; q = NX[q]) { const dx = PX[q] - x, dy = PY[q] - y; if (dx * dx + dy * dy < r2) return true; }
      return false;
    };
    const h = clamp(minSep * 0.35, 0.2, 0.8), dtest = 0.5, maxSteps = Math.ceil((d.dw + d.dh) * 1.5 / h);
    let steps = 0;
    const vec = (x, y, px, py) => { const a = dir(x, y); let vx = Math.cos(a), vy = Math.sin(a); if (vx * px + vy * py < 0) { vx = -vx; vy = -vy; } return [vx, vy]; };
    const half = (x0, y0, sx, sy) => {
      const pts = []; let x = x0, y = y0, px = sx, py = sy;
      for (let k = 0; k < maxSteps && steps < budget; k++, steps++) {
        const v1 = vec(x, y, px, py), mx = x + v1[0] * h / 2, my = y + v1[1] * h / 2, v2 = vec(mx, my, v1[0], v1[1]);
        const nx = x + v2[0] * h, ny = y + v2[1] * h;
        if (!inside(d, nx, ny)) break;
        const sp = sep(nx, ny);
        if (!sp || near(nx, ny, sp * dtest)) break;
        if (v2[0] * px + v2[1] * py < 0.5 && k > 0) break; // no sharp kinks
        x = nx; y = ny; px = v2[0]; py = v2[1]; pts.push(x, y);
      }
      return pts;
    };
    const queue = [];
    const trace = (x0, y0) => {
      if (!inside(d, x0, y0)) return;
      const sp = sep(x0, y0);
      if (!sp || near(x0, y0, sp * 0.92)) return;
      const a = dir(x0, y0), vx = Math.cos(a), vy = Math.sin(a);
      const f = half(x0, y0, vx, vy), b = half(x0, y0, -vx, -vy);
      const pts = rev(b).concat([x0, y0], f);
      let len = 0; for (let k = 2; k < pts.length; k += 2) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
      if (len < sp * 2.4) return;
      for (let k = 0; k < pts.length; k += 2) { const c = cellOf(pts[k], pts[k + 1]); PX.push(pts[k]); PY.push(pts[k + 1]); NX.push(head[c]); head[c] = PX.length - 1; }
      out.push({ layer, h: 1, pts: out.length % 2 ? rev(pts) : pts });
      const every = Math.max(1, Math.round(sp / h * 0.5));
      for (let k = 2; k < pts.length - 2; k += 2 * every) {
        let tx = pts[k + 2] - pts[k - 2], ty = pts[k + 3] - pts[k - 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        const s2 = sep(pts[k], pts[k + 1]) || sp;
        queue.push(pts[k] - ty * s2, pts[k + 1] + tx * s2, pts[k] + ty * s2, pts[k + 1] - tx * s2);
      }
    };
    const g = Math.max(minSep * 2, 2);
    cellGrid(d, g, (x, y) => {
      if (steps >= budget) return;
      trace(x, y);
      while (queue.length && steps < budget) { const qy = queue.pop(), qx = queue.pop(); trace(qx, qy); }
      queue.length = 0;
    });
  }
  function genEngrave(d) {
    const out = [], f = focal(), base = Math.max(0.35, spacing * 0.5), D2R = Math.PI / 180;
    const ET = engField();
    // pen 1: outlines (blob silhouettes)
    isoLines(blobField(), gw, gh, 0.5).forEach((pts) => {
      let len = 0; for (let k = 2; k < pts.length; k += 2) len += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]);
      if (len > base * 4) out.push({ layer: 0, pts });
    });
    // the hatch direction field
    const flowAng = (x, y) => { // along the tone contours, i.e. wrapping round the form
      const a = sampleArr(ET.xx, x, y), b = sampleArr(ET.xy, x, y), c = sampleArr(ET.yy, x, y);
      return 0.5 * Math.atan2(2 * b, a - c) + Math.PI / 2;
    };
    const baseAng = (x, y) => {
      let a = flowAng(x, y);
      if (f) { // lines converge on the point; blended on doubled angles as lines have no direction
        const w = clamp((0.2 + 0.9 * fall(f, x, y)), 0, 1), t = Math.atan2(f.y - y, f.x - x);
        const cx = Math.cos(2 * a) * (1 - w) + Math.cos(2 * t) * w, cy = Math.sin(2 * a) * (1 - w) + Math.sin(2 * t) * w;
        a = 0.5 * Math.atan2(cy, cx);
      }
      return a;
    };
    // ragged, etched edges where a layer of hatching fades out
    const edge = (x, y) => 0.05 * (Math.sin(x * 0.83 + Math.cos(y * 0.31) * 2) + Math.sin(y * 0.67 - x * 0.29));
    const minP = Math.max(PEN * 1.8, base * 0.7), budget = 260000;
    const layerSpec = [ // threshold, offset angle, spacing light -> dark, pen
      [0.16, 0, 3.4, 0.75, 1],
      [0.42, 90, 3.0, 0.85, 2],
      [0.7, 45, 2.6, 1.1, 2],
      [0.88, 135, 2.4, 1.3, 2]
    ];
    for (const [thr, off, dl, dd, pen] of layerSpec) {
      const sep = (x, y) => {
        const t = D(x, y), th = thr + edge(x, y);
        if (t < th) return 0;
        const u = Math.pow(clamp((t - th) / (1 - th), 0, 1), 0.85);
        return Math.max(minP, base * (dl - (dl - dd) * u));
      };
      streamHatch(d, (x, y) => baseAng(x, y) + off * D2R, sep, Math.max(minP, base * dd), pen, out, budget);
    }
    // dots: soften where the first hatch begins, and a scatter in the half-tones (pen 2)
    const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, t1 = 0.16, s = base * 1.1, r = Math.max(PEN * 0.5, base * 0.1);
    cellGrid(d, s, (x, y, i, j) => {
      const t = D(x, y);
      const p = sst(t1 * 0.35, t1, t) * (1 - sst(t1 + 0.02, t1 + 0.16, t)) * 0.45 + sst(t1 + 0.15, 0.95, t) * 0.05;
      if (hash(i, j) >= p) return;
      let px = x + (hash(i + 3, j) - 0.5) * s, py = y + (hash(i, j + 5) - 0.5) * s;
      if (f) [px, py] = pull(f, px, py, f.R * 0.5);
      out.push({ layer: 1, pts: circ(px, py, r, 6) });
    });
    return out;
  }

  // ---------------- etch: a needle etching built from little groups of parallel strokes ----------------
  // One fine line weight, tone from how many strokes stack up. Outlines are broken and restated; the drawing
  // fades to the edges.
  function genEtch(d) {
    const out = [], f = focal(), sp = Math.max(0.4, spacing * 0.5), D2R = Math.PI / 180;
    const ET = engField();
    const formAng = (x, y) => {
      const a = sampleArr(ET.xx, x, y), b = sampleArr(ET.xy, x, y), c = sampleArr(ET.yy, x, y);
      let ang = 0.5 * Math.atan2(2 * b, a - c) + Math.PI / 2;
      if (f) {
        const w = clamp((0.15 + 0.9 * fall(f, x, y)), 0, 1), t = Math.atan2(f.y - y, f.x - x);
        ang = 0.5 * Math.atan2(Math.sin(2 * ang) * (1 - w) + Math.sin(2 * t) * w, Math.cos(2 * ang) * (1 - w) + Math.cos(2 * t) * w);
      }
      return ang;
    };
    // vignette: the drawing thins out and stops towards the edges (centred on the focal point if there is one)
    const vc = f ? [f.x, f.y] : [d.mx + d.dw / 2, d.my + d.dh * 0.45];
    const T = (x, y) => {
      const r = Math.hypot((x - vc[0]) / d.dw * 1.6, (y - vc[1]) / d.dh * 1.25) * 1.15 + 0.12 * (Math.sin(x * 0.21 + y * 0.13) + Math.sin(y * 0.17 - x * 0.07));
      return D(x, y) * (1 - clamp((r - 0.55) / 0.4, 0, 1));
    };
    // pen 1: broken, restated outlines
    let n = 0;
    isoLines(blobField(), gw, gh, 0.5).forEach((pl) => {
      let k = 0;
      while (k < pl.length - 2) {
        const seg = [], want = sp * (4 + 10 * hash(n, 3));
        let len = 0;
        for (; k < pl.length - 2 && len < want; k += 2) { seg.push(pl[k], pl[k + 1]); len += Math.hypot(pl[k + 2] - pl[k], pl[k + 3] - pl[k + 1]); }
        if (seg.length >= 4 && T(seg[0], seg[1]) > 0.03) {
          out.push({ layer: 0, pts: seg });
          if (hash(n, 9) < 0.45) { // restate it beside itself, a little shorter
            const o = sp * (0.25 + 0.35 * hash(n, 11)) * (hash(n, 13) < 0.5 ? -1 : 1), re = [];
            for (let q = 2; q < seg.length - 2; q += 2) { let tx = seg[q + 2] - seg[q - 2], ty = seg[q + 3] - seg[q - 1]; const l = Math.hypot(tx, ty) || 1; re.push(seg[q] - ty / l * o, seg[q + 1] + tx / l * o); }
            if (re.length >= 4) out.push({ layer: 0, pts: re });
          }
        }
        n++;
        let gap = sp * (0.6 + 2.2 * hash(n, 5)); // a break before the next bit
        for (; k < pl.length - 2 && gap > 0; k += 2) gap -= Math.hypot(pl[k + 2] - pl[k], pl[k + 3] - pl[k + 1]);
      }
    });
    // stroke groups, layer by layer: threshold, angle offset from the form, jitter, pen
    const G = sp * 5.5;
    const layers = [[0.12, 0, 20, 1], [0.38, 75, 30, 1], [0.62, 125, 40, 2], [0.82, 35, 80, 2]];
    layers.forEach(([thr, off, jit, pen], li) => {
      cellGrid(d, G * (li < 2 ? 1 : 1.1), (cx0, cy0, i, j) => {
        const gx = cx0 + (hash(i + li * 31, j) - 0.5) * G, gy = cy0 + (hash(i, j + li * 17) - 0.5) * G;
        const t = T(gx, gy);
        if (t < thr || hash(i + 7, j + li * 13) > 0.25 + 0.5 * clamp((t - thr) / 0.25, 0, 1)) return;
        const ang = formAng(gx, gy) + (off + (hash(i + 2, j + li * 5) - 0.5) * 2 * jit) * D2R;
        const c = Math.cos(ang), s = Math.sin(ang);
        const nStroke = 3 + Math.floor(hash(i + 11, j + li) * 6), gapS = Math.max(PEN * 2.2, sp * (1.15 - 0.45 * t));
        const L = G * (0.9 + 1.0 * hash(j + li, i + 3)) * (li < 2 ? 1.2 : 0.8), bend = (hash(i + 5, j + 9 + li) - 0.5) * L * 0.12;
        const step = Math.max(0.3, sp * 0.25), minT = thr * 0.8;
        for (let q = 0; q < nStroke; q++) {
          const o = (q - (nStroke - 1) / 2) * gapS, ox = gx - s * o, oy = gy + c * o;
          const l2 = L * (0.75 + 0.5 * hash(q + i * 3, j + li)) / 2, sh0 = (hash(q, i + j + li) - 0.5) * L * 0.25;
          const at = (u) => { const b = bend * (1 - (u / l2) * (u / l2)); return [ox + c * (u + sh0) - s * b, oy + s * (u + sh0) + c * b]; };
          const segs = traceRuns(at, -l2, l2, step, (x, y) => inside(d, x, y) && T(x, y) > minT);
          segs.forEach((pts) => { if (pts.length >= 4) out.push({ layer: pen, h: 1, pts: q % 2 ? rev(pts) : pts }); });
        }
      });
    });
    // curls where the picture is busy (hair, foliage) and short flicks in the half-tones
    let tr = 0; for (let k = 0; k < ET.xx.length; k += 7) tr += ET.xx[k] + ET.yy[k]; tr /= ET.xx.length / 7;
    cellGrid(d, sp * 2.6, (x0, y0, i, j) => {
      const x = x0 + (hash(i, j + 41) - 0.5) * sp * 2, y = y0 + (hash(i + 41, j) - 0.5) * sp * 2, t = T(x, y);
      if (t < 0.25) return;
      const busy = (sampleArr(ET.xx, x, y) + sampleArr(ET.yy, x, y)) / (tr + 1e-9);
      if (busy > 1.4 && hash(i + 13, j + 29) < 0.3 * clamp(busy / 4, 0, 1)) {
        const r0 = sp * (1.0 + 1.0 * hash(i, j + 3)), a0 = hash(i + 9, j) * Math.PI * 2, dir = hash(j, i) < 0.5 ? 1 : -1, pts = [];
        for (let k = 0; k <= 22; k++) { const a = a0 + dir * k / 22 * Math.PI * 3.2, r = r0 * (0.35 + 0.65 * k / 22); pts.push(x + Math.cos(a) * r + k / 22 * sp * 0.8 * Math.cos(a0), y + Math.sin(a) * r + k / 22 * sp * 0.8 * Math.sin(a0)); }
        out.push({ layer: 1, pts });
      } else if (t < 0.7 && hash(i + 3, j + 77) < 0.08) {
        const a = formAng(x, y) + (hash(i, j + 5) - 0.5) * 1.2, l = sp * (0.5 + 0.6 * hash(j, i + 8));
        out.push({ layer: 1, pts: [x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a) * l * 1.15 + Math.cos(a + 2.2) * l * 0.25, y + Math.sin(a) * l * 1.15 + Math.sin(a + 2.2) * l * 0.25] });
      }
    });
    return out;
  }

  // ---------------- blobs: the dark areas, outlined and hatched ----------------
  function genBlobs(d) {
    const F = blobField(), out = [], f = focal(), isIn = (x, y) => sampleArr(F, x, y) > 0.5;
    isoLines(F, gw, gh, 0.5).forEach((pts) => out.push({ layer: 0, pts }));
    if (f) radialLines(d, f, spacing, isIn, 1, out, beside);
    else hatchWhere(d, Math.PI / 4, spacing, isIn, 1, out, beside * spacing); // each ink sits a little beside the last
    return out;
  }

  // ---------------- technical: lineweights and section hatching ----------------
  function genTechnical(d) {
    const out = [], B = fields().B, BB = blobField(), sp = spacing, w = Math.max(0.15, PEN * 0.7), f = focal();
    const heavy = (pts) => {
      out.push({ layer: 0, pts });
      out.push({ layer: 0, pts: rev(offsetPoly(pts, w)) }); out.push({ layer: 0, pts: offsetPoly(pts, -w) });
    };
    // pen 1: outlines, the silhouette of the smoothed tone
    isoLines(BB, gw, gh, 0.5).forEach(heavy);
    // pen 2: tone lines at the quarter tones
    isoMulti(B, gw, gh, [0.28, 0.72]).forEach((ls) => ls.forEach((pts) => out.push({ layer: 1, pts })));
    // pen 3: section hatching in tonal bands (each ink sits a little beside the last)
    const t1 = 0.3, t2 = 0.55, t3 = 0.78, by = beside * sp;
    if (f) {
      radialLines(d, f, sp * 2, (x, y) => D(x, y) > t1, 2, out, beside / 2);
      radialLines(d, f, sp * 2, (x, y) => D(x, y) > t2, 2, out, 0.5 + beside / 2);
      ringLines(d, f, sp, (x, y) => D(x, y) > t3, 2, out, beside);
    } else {
      hatchWhere(d, Math.PI / 4, sp * 2, (x, y) => D(x, y) > t1, 2, out, by);
      hatchWhere(d, Math.PI / 4, sp * 2, (x, y) => D(x, y) > t2, 2, out, sp + by);
      hatchWhere(d, -Math.PI / 4, sp, (x, y) => D(x, y) > t3, 2, out, by);
    }
    return out;
  }

  // ---------------- duotone: two line screens at different angles, waves swelling with the tone ----------------
  function lineScreen(d, angle, sp, tone, layer, out, f) {
    const c = Math.cos(angle), s = Math.sin(angle), diag = Math.hypot(d.dw, d.dh);
    const cx = d.mx + d.dw / 2, cy = d.my + d.dh / 2, step = Math.max(0.2, sp * 0.1), fq = 3.5 / sp;
    let idx = 0;
    for (let u = -diag / 2; u <= diag / 2; u += sp) {
      const ox = cx - s * u, oy = cy + c * u, segs = [];
      let cur = [], ph = 0;
      const flush = () => { if (cur.length >= 4) segs.push(cur); cur = []; };
      for (let v = -diag / 2; v <= diag / 2; v += step) {
        let x = ox + c * v, y = oy + s * v;
        if (!inside(d, x, y)) { flush(); continue; }
        const t = tone(D(x, y));
        if (t < 0.04) { flush(); continue; }
        ph += step * fq * (0.9 + t * 3.2);
        const off = Math.sin(ph) * sp * 0.5 * t * 1.15;
        x -= s * off; y += c * off;
        if (f) [x, y] = pull(f, x, y, f.R * 0.28);
        cur.push(clamp(x, d.mx, d.mx + d.dw), clamp(y, d.my, d.my + d.dh));
      }
      flush();
      if (idx++ % 2) { segs.reverse(); segs.forEach((p) => out.push({ layer, pts: rev(p) })); } else segs.forEach((p) => out.push({ layer, pts: p }));
    }
  }
  function genDuotone(d) {
    const out = [], f = focal();
    const dark = (k) => clamp((k - 0.35) / 0.6, 0, 1); // shadows
    const light = (k) => clamp(k / 0.5, 0, 1) * (1 - 0.5 * clamp((k - 0.7) / 0.3, 0, 1)); // highlights and mids, easing off in the shadows
    lineScreen(d, 15 * Math.PI / 180, spacing, dark, 0, out, f);
    lineScreen(d, 75 * Math.PI / 180, spacing, light, 1, out, f);
    return out;
  }

  // ---------------- ridges: rows lifted by the tone, back lines hidden behind front ones ----------------
  function genRidges(d) {
    const f = focal(), sp = spacing, H = sp * 5;
    const rows = Math.max(2, Math.floor((d.dh - H) / sp) + 1), gap = rows > 1 ? (d.dh - H) / (rows - 1) : 0;
    const dx = Math.max(0.3, sp * 0.12), cols = Math.max(2, Math.floor(d.dw / dx) + 1), step = d.dw / (cols - 1);
    const env = new Float64Array(cols).fill(Infinity), lines = new Array(rows);
    const hAt = (x, y) => {
      let h = 0; for (let b = -2; b <= 2; b++) h += D(clamp(x + b * step * 1.5, d.mx, d.mx + d.dw), y);
      h /= 5;
      if (f) h += 0.9 * fall(f, x, y);
      return h;
    };
    const ys = new Float64Array(cols);
    for (let i = rows - 1; i >= 0; i--) { // front (bottom) to back
      const yb = d.my + H + i * gap, runs = [];
      let cur = [], prevVis = false;
      for (let k = 0; k < cols; k++) {
        const x = d.mx + k * step, y = Math.max(d.my, yb - H * hAt(x, yb));
        ys[k] = y;
        const vis = y < env[k] - 1e-6;
        if (k > 0 && vis !== prevVis) { // the line crosses the front silhouette between two samples
          const e0 = env[k - 1], e1 = env[k], y0 = ys[k - 1];
          let t = 0.5;
          if (isFinite(e0) && isFinite(e1)) { const dn = (y - y0) - (e1 - e0); t = Math.abs(dn) > 1e-9 ? clamp((e0 - y0) / dn, 0, 1) : 0.5; }
          const xc = x - step + t * step, yc = y0 + (y - y0) * t;
          if (vis) cur = [xc, yc]; else { cur.push(xc, yc); if (cur.length >= 4) runs.push(cur); cur = []; }
        }
        if (vis) cur.push(x, y);
        prevVis = vis;
      }
      if (cur.length >= 4) runs.push(cur);
      for (let k = 0; k < cols; k++) if (ys[k] < env[k]) env[k] = ys[k];
      lines[i] = runs;
    }
    const out = [];
    for (let i = 0; i < rows; i++) {
      const r = lines[i];
      if (i % 2) { for (let k = r.length - 1; k >= 0; k--) out.push({ layer: 0, pts: rev(r[k]) }); } else r.forEach((p) => out.push({ layer: 0, pts: p }));
    }
    return out;
  }

  // ---------------- triangles: a grid of triangles sized and hatched by tone ----------------
  function genTris(d) {
    const a = spacing * 2.5, h = a * Math.sqrt(3) / 2, f = focal(), out = [];
    const rows = Math.ceil(d.dh / h), cols = Math.ceil(d.dw / (a / 2)) + 1, D2R = Math.PI / 180;
    for (let r = 0; r < rows; r++) {
      const yt = d.my + r * h, yb = yt + h;
      for (let q = 0; q < cols; q++) {
        const k = r % 2 ? cols - 1 - q : q, x0 = d.mx + (k - 1) * a / 2, up = (k + r) % 2 === 0;
        const X = [x0, x0 + a, x0 + a / 2], Y = up ? [yb, yb, yt] : [yt, yt, yb];
        const cx = x0 + a / 2, cy = up ? yb - h / 3 : yt + h / 3, dk = focusDk(f, cx, cy, 0.6);
        const sc = Math.min(0.92, Math.sqrt(dk) * 0.95);
        if (sc * a < PEN * 4) continue;
        const px = X.map((x) => cx + (x - cx) * sc), py = Y.map((y) => cy + (y - cy) * sc);
        if (!allIn(d, px, py)) continue;
        out.push({ layer: 0, pts: ring(px, py) });
        if (dk > 0.15) scanFill(px, py, (up ? 60 : 120) * D2R, toneStep(dk), 1, out, q % 2);
      }
    }
    return out;
  }

  // ---------------- growth: a reaction-diffusion pattern, seeded and steered by the picture ----------------
  function genGrowth(d) {
    const cell = Math.max(0.6, spacing * 0.5);
    let GW = Math.max(8, Math.round(d.dw / cell)), GH = Math.max(8, Math.round(d.dh / cell));
    if (GW * GH > 36000) { const f = Math.sqrt(36000 / (GW * GH)); GW = Math.max(8, Math.floor(GW * f)); GH = Math.max(8, Math.floor(GH * f)); }
    const NC = GW * GH, cw = d.dw / GW, ch = d.dh / GH;
    const Ua = new Float32Array(NC).fill(1), Va = new Float32Array(NC);
    const mask = new Uint8Array(NC), attr = new Float32Array(NC);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const c = j * GW + i, a = D(d.mx + (i + 0.5) * cw, d.my + (j + 0.5) * ch);
      attr[c] = a; mask[c] = a > 0.12 ? 1 : 0;
    }
    // sparse seeds (~2% of cells); dense seeding collapses the reaction
    const f = focal();
    if (f) { // grow outward from the point: seeds are dense there and thin out with distance
      const Rg = f.R * 1.2; // how far the growth reaches
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
        const c = j * GW + i, x = d.mx + (i + 0.5) * cw, y = d.my + (j + 0.5) * ch, rr = Math.hypot(x - f.x, y - f.y) / Rg;
        if (rr < 0.12) mask[c] = 1;
        if (rr > 1 + 0.15 * (hash(c, 3) - 0.5)) { mask[c] = 0; continue; } // ragged edge to the reach
        if (!mask[c] || hash(c, 17) >= 0.05 * Math.exp(-rr * rr)) continue;
        for (const o of [0, -1, 1, -GW, GW]) { const c2 = c + o; if (c2 >= 0 && c2 < NC && mask[c2]) { Va[c2] = 0.55; Ua[c2] = 0.45; } }
      }
    }
    for (let c = 0; c < NC; c++) {
      if (f || !mask[c] || hash(c, 17) >= 0.02) continue;
      for (const o of [0, -1, 1, -GW, GW]) { const c2 = c + o; if (c2 >= 0 && c2 < NC && mask[c2]) { Va[c2] = 0.55; Ua[c2] = 0.45; } }
    }
    // Outside the dark area counts as fresh chemical (1, 0), so edges feed the pattern. With a border of such cells
    // all round, only the dark cells need computing.
    const iters = 400, Du = 0.21, Dv = 0.105, W = GW + 2, NP = W * (GH + 2), on = [];
    let ua = new Float32Array(NP).fill(1), va = new Float32Array(NP), ub = new Float32Array(NP).fill(1), vb = new Float32Array(NP);
    for (let c = 0; c < NC; c++) if (mask[c]) { const p = ((c / GW | 0) + 1) * W + c % GW + 1; on.push(p); ua[p] = Ua[c]; va[p] = Va[c]; }
    const cells = Int32Array.from(on), n = cells.length, feed = new Float64Array(n), kill = new Float64Array(n);
    for (let c = 0, k = 0; c < NC; c++) if (mask[c]) { const F = 0.034 + 0.022 * attr[c]; feed[k] = F; kill[k++] = F + (0.060 + 0.004 * attr[c]); }
    for (let it = 0; it < iters; it++) {
      for (let k = 0; k < n; k++) {
        const c = cells[k], u = ua[c], v = va[c], uvv = u * v * v;
        const nu = u + Du * (ua[c - 1] + ua[c + 1] + ua[c - W] + ua[c + W] - 4 * u) - uvv + feed[k] * (1 - u);
        const nv = v + Dv * (va[c - 1] + va[c + 1] + va[c - W] + va[c + W] - 4 * v) + uvv - kill[k] * v;
        ub[c] = nu < 0 ? 0 : nu > 1 ? 1 : nu;
        vb[c] = nv < 1e-20 ? 0 : nv > 1 ? 1 : nv; // tiny leftovers would only slow the arithmetic down
      }
      let t = ua; ua = ub; ub = t; t = va; va = vb; vb = t;
    }
    for (let c = 0; c < NC; c++) Va[c] = va[((c / GW | 0) + 1) * W + c % GW + 1];
    const out = [];
    for (let j = 0; j < GH; j++) {
      const runs = [];
      let run = null;
      for (let i = 0; i <= GW; i++) {
        const c = j * GW + i, on = i < GW && mask[c] && Va[c] > 0.2;
        if (on) { (run || (run = [])).push(d.mx + (i + 0.5) * cw, d.my + (j + 0.5) * ch - Va[c] * ch * 0.4); }
        else if (run) { if (run.length >= 4) runs.push(run); run = null; }
      }
      if (j % 2) { runs.reverse(); runs.forEach((r) => out.push({ layer: 0, pts: rev(r) })); }
      else runs.forEach((r) => out.push({ layer: 0, pts: r }));
    }
    return out;
  }

  // ---------------- bars: upright stripes, each a line as wide as the picture is dark there ----------------
  // A wide line is filled with strokes. The two outer ones follow its edges exactly. Each one further in keeps the same
  // distance from the edge all along, so strokes only ever end in the middle of the line, where nobody sees the end.
  const PITCH = PEN * 0.9; // from stroke to stroke: a small overlap, so that no paper shows through
  const FULL = 0.94; // the most of a stripe that is filled, so that neighbours stay apart
  function genBars(d) {
    const n = Math.max(1, Math.round(d.dw / spacing)), S = d.dw / n, f = focal(), out = [];
    const m = Math.ceil(d.dh / 0.25), dy = d.dh / m, ys = Array.from({ length: m + 1 }, (_, j) => d.my + j * dy);
    // The tone of a stripe: an average that reaches half way into its neighbours and fades out there, then smoothed downwards.
    const reach = 0.75 * S, nx = Math.max(4, Math.ceil(reach / d.dw * gw)), across = [];
    for (let i = -nx + 1; i < nx; i++) across.push([i / nx * reach, 1 + Math.cos(Math.PI * i / nx)]);
    const all = across.reduce((a, [, k]) => a + k, 0), sigma = Math.max(0.6, 0.15 * S), r = Math.ceil(2.5 * sigma / dy);
    const soft = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-(((i - r) * dy / sigma) ** 2) / 2)), sum = soft.reduce((a, b) => a + b);
    for (let i = beside ? -1 : 0; i < n; i++) {
      const x = d.mx + (i + 0.5 + beside) * S; // each ink of a CMYK plot has its own place next to the others
      const raw = ys.map((y) => { let a = 0; for (const [dx, k] of across) a += k * D(x + dx, y); a /= all; return f ? clamp(a + 0.35 * fall(f, x, y), 0, 1) : a; });
      const half = new Float64Array(m + 1); // half the width of the line
      for (let j = 0; j <= m; j++) { let a = 0; for (let k = -r; k <= r; k++) a += soft[k + r] * raw[clamp(j + k, 0, m)]; half[j] = a / sum * FULL * S / 2; }
      const strokes = wideLine(x, ys, half, dy);
      for (const pts of joined(strokes, PITCH * 1.3)) out.push({ layer: 0, pts: simplified(pts, 0.01) });
    }
    return out;
  }
  function wideLine(x, ys, half, dy) {
    const m = half.length, out = [], most = half.reduce((a, b) => Math.max(a, b)), off = new Float64Array(m);
    // Where a stroke at distance off from the middle has off > least. Ends are placed between two samples.
    const runs = (least, side, long) => {
      let cur = [], top = 0;
      const flush = () => { if (cur.length >= 4 && top >= long) out.push(cur); cur = []; top = 0; };
      const cross = (j) => { const t = (least - off[j]) / (off[j + 1] - off[j]); cur.push(x + side * least, ys[j] + t * dy); };
      for (let j = 0; j < m; j++) {
        const on = off[j] > least;
        if (on) { if (!cur.length && j) cross(j - 1); cur.push(x + side * off[j], ys[j]); top = Math.max(top, off[j]); }
        else if (cur.length) { cross(j - 1); flush(); }
      }
      flush();
    };
    // Thinner than the pen: a single line, down to a quarter of the pen's width. Lighter than that stays white.
    let cur = [];
    const thin = () => { if (cur.length > 2 * 2 / dy) out.push(cur); cur = []; };
    for (let j = 0; j < m; j++) {
      const slope = (half[Math.min(m - 1, j + 1)] - half[Math.max(0, j - 1)]) / dy / 2;
      off[j] = half[j] - PEN / 2 * Math.sqrt(1 + slope * slope);
      if (half[j] < PEN / 4) thin(); else cur.push(x - Math.max(0, off[j]), ys[j]); // left edge, or the middle
    }
    thin();
    runs(0, 1, PITCH / 5); // right edge: parts from the left one where the line gets wider than the pen
    for (let k = 1; PEN / 2 + (k - 0.5) * PITCH < most; k++) {
      const r = PEN / 2 + k * PITCH, w = Math.floor(r / dy), was = Float64Array.from(off);
      for (let j = 0; j < m; j++) {
        let v = Infinity;
        for (let i = Math.max(0, j - w); i <= Math.min(m - 1, j + w); i++) v = Math.min(v, half[i] - Math.sqrt(r * r - ((i - j) * dy) ** 2));
        off[j] = v;
      }
      const inner = Float64Array.from(off);
      // What is left between the two strokes before these ones gets a line in the middle if it is too wide to leave open.
      for (let j = 0; j < m; j++) off[j] = was[j] > PITCH * 0.6 && inner[j] < PITCH * 0.25 ? 1 : -1;
      middle(x, ys, off, dy, out);
      off.set(inner);
      runs(PITCH * 0.25, -1, 0); runs(PITCH * 0.25, 1, 0);
    }
    return out;
  }
  function middle(x, ys, on, dy, out) {
    for (let j = 0; j < ys.length; j++) if (on[j] > 0) {
      const from = j; while (j + 1 < ys.length && on[j + 1] > 0) j++;
      out.push([x, ys[from] - (from ? dy / 2 : 0), x, ys[j] + (j + 1 < ys.length ? dy / 2 : 0)]);
    }
  }
  // Draw strokes in an order with short ways between them, without lifting the pen where one ends next to another.
  function joined(strokes, near) {
    const left = strokes.slice(), out = [];
    if (!left.length) return out;
    let cur = left.shift().slice();
    while (left.length) {
      const x = cur[cur.length - 2], y = cur[cur.length - 1]; let best = Infinity, at = 0, turned = false;
      left.forEach((q, i) => {
        const a = Math.hypot(q[0] - x, q[1] - y), b = Math.hypot(q[q.length - 2] - x, q[q.length - 1] - y);
        if (a < best) { best = a; at = i; turned = false; }
        if (b < best) { best = b; at = i; turned = true; }
      });
      const q = left.splice(at, 1)[0], next = turned ? rev(q) : q;
      if (best <= near) for (const v of next) cur.push(v); else { out.push(cur); cur = next.slice(); }
    }
    out.push(cur);
    return out;
  }
  // Leaves out points that are closer than tol to the line between the ones that stay.
  function simplified(p, tol) {
    const keep = new Uint8Array(p.length / 2), stack = [[0, keep.length - 1]]; keep[0] = keep[keep.length - 1] = 1;
    while (stack.length) {
      const [a, b] = stack.pop(), ax = p[2 * a], ay = p[2 * a + 1], bx = p[2 * b] - ax, by = p[2 * b + 1] - ay, L = bx * bx + by * by;
      let far = tol, at = -1;
      for (let i = a + 1; i < b; i++) {
        const u = p[2 * i] - ax, v = p[2 * i + 1] - ay, t = L ? clamp((u * bx + v * by) / L, 0, 1) : 0, e = Math.hypot(u - t * bx, v - t * by);
        if (e > far) { far = e; at = i; }
      }
      if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    const out = []; keep.forEach((k, i) => { if (k) out.push(p[2 * i], p[2 * i + 1]); }); return out;
  }

  return { INKS, STYLES, PEN, render, blackLines };
})();
