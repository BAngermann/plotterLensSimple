// Pictures from solid shapes or letters, for a pen plotter: the Letters and Shapes films, and the test page primitive.html.
//
// The method is that of primitive by Michael Fogleman (https://github.com/fogleman/primitive, MIT License, copyright
// (C) 2016 Michael Fogleman, see licenses/primitive-MIT.txt): try random shapes, improve the best one step by step, keep it, and go on with the next.
//
// What is different for pens:
// - Shapes are solid and hide what is below them. Each is filled with evenly spaced lines of one or more pens, so its
//   color comes from a fixed list (a number of steps per pen) instead of being free.
// - Because shapes are solid, a shape can be scored from sums along its rows, without visiting its pixels.
// - Shapes can also be letters: outlines with hollows and holes, as in a font. See KINDS.glyph and Model.glyphs.
// - The preview only paints shapes over each other. Which lines are really visible is worked out when saving.
const Primitive = (() => {
  "use strict";
  const PEN = 0.3; // mm
  // Pens in plotting order, with the angle of their lines in degrees and how many steps of line density they have.
  const INKS = {
    k: { steps: 6, pens: [["black", "#000000", 45]] },
    br: { steps: 5, pens: [["red", "#e00000", 75], ["black", "#000000", 15]] },
    cmyk: { steps: 3, pens: [["yellow", "#ffe600", 0], ["magenta", "#e6007e", 75], ["cyan", "#00a4e4", 15], ["black", "#1a1a1a", 45]] }
  };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = Math.random;
  const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

  // ---------------- colors: every combination of line densities ----------------
  const CUBE = 20;
  const palettes = {};
  function palette(inks) {
    if (palettes[inks]) return palettes[inks];
    const { steps, pens } = INKS[inks], fills = [], n = (steps + 1) ** pens.length;
    for (let i = 0; i < n; i++) {
      const levels = pens.map((_, p) => Math.floor(i / (steps + 1) ** p) % (steps + 1)), c = [1, 1, 1];
      pens.forEach(([, hex], p) => { for (let k = 0; k < 3; k++) c[k] *= 1 - levels[p] / steps * (1 - parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16) / 255); });
      fills.push({ levels, c });
    }
    const near = new Uint16Array(CUBE ** 3); // the closest fill for each color
    for (let i = 0; i < near.length; i++) {
      const r = (i % CUBE + 0.5) / CUBE, g = ((i / CUBE | 0) % CUBE + 0.5) / CUBE, b = ((i / CUBE / CUBE | 0) + 0.5) / CUBE;
      let best = Infinity;
      fills.forEach(({ c }, f) => { const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (d < best) { best = d; near[i] = f; } });
    }
    return (palettes[inks] = { fills, near });
  }

  // ---------------- shapes ----------------
  // { t, v }: tri [x, y, x, y, x, y], rect and oval [x, y, half width, half height, angle], glyph [x, y, size, size, angle]
  // with g: { rough, fine }, two versions of the closed outlines as [x, y, x, y, ...] around (0, 0), capitals 1 high, holes running the other way round (as in
  // fonts, with curves already turned into short lines).
  const KINDS = { tri: ["tri"], rect: ["rect"], oval: ["oval"], mix: ["tri", "rect", "oval"], glyph: ["glyph"] };
  function outline({ t, v, g }, sides = 20) { // a list of closed outlines, each with its corners in order
    if (t === "tri") return [v];
    const [x, y, a, b, angle] = v, c = Math.cos(angle), s = Math.sin(angle);
    const place = (q) => { const out = new Array(q.length); for (let i = 0; i < q.length; i += 2) { const m = a * q[i], n = b * q[i + 1]; out[i] = x + m * c - n * s; out[i + 1] = y + m * s + n * c; } return out; };
    return t === "glyph" ? (sides < 40 ? g.rough : g.fine).map(place) : [place(t === "rect" ? BOX : circle(sides))];
  }
  const BOX = [-1, -1, 1, -1, 1, 1, -1, 1], circles = {};
  const circle = (n) => circles[n] || (circles[n] = Array.from({ length: 2 * n }, (_, i) => (i & 1 ? Math.sin : Math.cos)(2 * Math.PI * (i >> 1) / n)));
  // Letters from an outline font like noto-serif.js: one glyph for each character given.
  function glyphs(font, weight, chars) {
    const all = font.weights[weight], k = 1 / font.capHeight;
    const flat = (points, off) => { // curves into lines that stay within off of them
      const p = [], out = [], n = points.length / 3, at = (i) => p[(i + p.length) % p.length];
      for (let i = 0; i < n; i++) p.push([points[3 * i] * k, -points[3 * i + 1] * k, points[3 * i + 2]]);
      const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (let i = 0; i < n; i++) {
        const b = p[i]; if (b[2]) { out.push(b[0], b[1]); continue; }
        const a = at(i - 1)[2] ? at(i - 1) : mid(at(i - 1), b), c = at(i + 1)[2] ? at(i + 1) : mid(b, at(i + 1));
        const steps = Math.max(1, Math.ceil(Math.sqrt(Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]) / 4 / off)));
        for (let s = 1; s <= steps; s++) { // the end of a curve is added here only if no point of the font is there
          const t = s / steps, u = 1 - t; if (s === steps && at(i + 1)[2]) break;
          out.push(u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]);
        }
      }
      return out;
    };
    return chars.map((ch) => {
      const make = (off) => all[ch].slice(1).map((l) => flat(l, off)); // the first entry is the width
      const rough = make(0.02), fine = make(0.0015), box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of fine) p.forEach((v, i) => { const j = i & 1; box[j] = Math.min(box[j], v); box[j + 2] = Math.max(box[j + 2], v); });
      for (const p of [...rough, ...fine]) p.forEach((v, i) => { p[i] = v - (box[i & 1] + box[(i & 1) + 2]) / 2; }); // turn around the middle
      return { rough, fine };
    });
  }
  function valid({ t, v }) {
    if (t === "glyph") return true; // no slivers: no triangle corner below 15 degrees, no bar thinner than 1:8
    if (t !== "tri") return Math.min(v[2], v[3]) * 8 >= Math.max(v[2], v[3]);
    const a = Math.hypot(v[2] - v[0], v[3] - v[1]), b = Math.hypot(v[4] - v[2], v[5] - v[3]), c = Math.hypot(v[0] - v[4], v[1] - v[5]);
    const area = Math.abs((v[2] - v[0]) * (v[5] - v[1]) - (v[4] - v[0]) * (v[3] - v[1]));
    return area > 0.26 * Math.max(a * b, b * c, c * a); // sin 15 degrees
  }

  // Crossings along a line as [place, 1 or -1] -> the stretches that are inside. Works for outlines that overlap too.
  function windings(hits) {
    hits.sort((a, b) => a[0] - b[0]);
    const out = []; let n = 0, start = 0;
    for (const [at, turn] of hits) { if (n === 0) start = at; n += turn; if (n === 0 && at > start) out.push([start, at]); }
    return out;
  }

  // ---------------- finding the pixels of a shape ----------------
  class Rows { // after fill(): the pixels in row rows[i], from from[i] up to to[i], for every i below spans
    constructor(w, h) {
      this.w = w; this.h = h; this.L = new Float64Array(h); this.H = new Float64Array(h);
      this.rows = []; this.from = []; this.to = []; this.spans = 0;
    }
    fill(outlines, any) { this.spans = 0; if (any) this.coverAny(outlines); else this.coverConvex(outlines[0]); }
    put(y, a, b) {
      const { w } = this; a = clamp(Math.ceil(a - 0.5), 0, w); b = clamp(Math.ceil(b - 0.5), 0, w);
      if (b > a) { const i = this.spans++; this.rows[i] = y; this.from[i] = a; this.to[i] = b; }
    }
    coverConvex(p) { // every row has one stretch
      const { h, L, H } = this; let lo = Infinity, hi = -Infinity;
      for (let i = 1; i < p.length; i += 2) { if (p[i] < lo) lo = p[i]; if (p[i] > hi) hi = p[i]; }
      const y0 = Math.max(0, Math.ceil(lo - 0.5)), y1 = Math.min(h - 1, Math.ceil(hi - 0.5) - 1);
      for (let y = y0; y <= y1; y++) { L[y] = Infinity; H[y] = -Infinity; }
      for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) {
        let ax = p[k], ay = p[k + 1], bx = p[i], by = p[i + 1];
        if (ay > by) { let s = ax; ax = bx; bx = s; s = ay; ay = by; by = s; }
        const m = (bx - ax) / (by - ay), to = Math.min(y1, Math.ceil(by - 0.5) - 1);
        for (let y = Math.max(y0, Math.ceil(ay - 0.5)); y <= to; y++) { const x = ax + (y + 0.5 - ay) * m; if (x < L[y]) L[y] = x; if (x > H[y]) H[y] = x; }
      }
      for (let y = y0; y <= y1; y++) this.put(y, L[y], H[y]);
    }
    coverAny(outlines) { // hollows and holes: walk along each row and count the outlines that are crossed
      const { h } = this, MAX = 256; let top = h, last = -1;
      if (!this.hits) { this.hits = new Float64Array(h * MAX); this.turns = new Int8Array(h * MAX); this.found = new Int32Array(h); }
      const { hits, turns, found } = this;
      for (const p of outlines) for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) {
        const up = p[k + 1] > p[i + 1], a = up ? i : k, b = up ? k : i, ay = p[a + 1], by = p[b + 1];
        const y0 = Math.max(0, Math.ceil(ay - 0.5)), y1 = Math.min(h - 1, Math.ceil(by - 0.5) - 1); if (y0 > y1) continue;
        const m = (p[b] - p[a]) / (by - ay), turn = up ? -1 : 1;
        if (y0 < top) top = y0; if (y1 > last) last = y1;
        for (let y = y0; y <= y1; y++) { // each row stays sorted
          const x = p[a] + (y + 0.5 - ay) * m, o = y * MAX; let j = found[y]; if (j === MAX) continue;
          found[y]++;
          for (; j > 0 && hits[o + j - 1] > x; j--) { hits[o + j] = hits[o + j - 1]; turns[o + j] = turns[o + j - 1]; }
          hits[o + j] = x; turns[o + j] = turn;
        }
      }
      for (let y = top; y <= last; y++) {
        for (let j = 0, o = y * MAX, n = 0, start = 0; j < found[y]; j++) { if (n === 0) start = hits[o + j]; n += turns[o + j]; if (n === 0) this.put(y, start, hits[o + j]); }
        found[y] = 0;
      }
    }
  }

  // ---------------- the search ----------------
  // w, h: size of the picture that is compared, in pixels. All shapes are in these pixels.
  class Model extends Rows {
    constructor(w, h) {
      super(w, h); this.size = Math.min(w, h);
      this.t = new Float32Array(w * h * 3);
      const n = (w + 1) * h; // running sums along each row
      this.R = new Float64Array(n); this.G = new Float64Array(n); this.B = new Float64Array(n); this.Q = new Float64Array(n); this.E = new Float64Array(n);
      this.glyphs = []; // the letters to choose from
      this.shapes = []; this.tries = 0; this.kinds = KINDS.tri; this.colors = palette("k");
    }
    options(kind, inks) { this.kinds = KINDS[kind]; this.inks = inks; this.colors = palette(inks); }
    // px: RGBA pixels. The tones are stretched to the picture's own range before contrast is applied.
    target(px, contrast) {
      const { w, h, t, R, G, B, Q } = this, n = w * h, hist = new Uint32Array(256), gray = this.inks === "k";
      const lum = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      for (let i = 0; i < n; i++) hist[lum(4 * i) | 0]++;
      let lo = 0, hi = 255;
      for (let a = 0; lo < 255 && (a += hist[lo]) < n * 0.02; lo++);
      for (let a = 0; hi > 0 && (a += hist[hi]) < n * 0.02; hi--);
      const range = Math.max(hi - lo, 20);
      for (let y = 0, i = 0; y < h; y++) {
        let j = y * (w + 1), r = 0, g = 0, b = 0, q = 0;
        for (let x = 0; x < w; x++, i++, j++) {
          const l = gray ? lum(4 * i) : 0;
          for (let k = 0; k < 3; k++) t[3 * i + k] = clamp((((gray ? l : px[4 * i + k]) - lo) / range - 0.5) * contrast + 0.5, 0, 1);
          const u = t[3 * i], v = t[3 * i + 1], z = t[3 * i + 2];
          R[j + 1] = r += u; G[j + 1] = g += v; B[j + 1] = b += z; Q[j + 1] = q += u * u + v * v + z * z;
        }
      }
    }
    clear() { // blank paper: E is how wrong it is
      const { w, h, t, E } = this; this.error = 0; this.shapes = [];
      for (let y = 0, i = 0; y < h; y++) {
        let j = y * (w + 1), e = 0;
        for (let x = 0; x < w; x++, i += 3, j++) E[j + 1] = e += (1 - t[i]) ** 2 + (1 - t[i + 1]) ** 2 + (1 - t[i + 2]) ** 2;
        this.error += e;
      }
    }
    cover(shape) { this.fill(outline(shape), shape.t === "glyph"); }
    gain(shape) { // how much closer the picture gets with this shape in its best fill
      this.tries++;
      this.cover(shape);
      const { w, rows, from, to, R, G, B, Q, E } = this; let n = 0, r = 0, g = 0, b = 0, q = 0, e = 0;
      for (let s = 0; s < this.spans; s++) {
        const o = rows[s] * (w + 1), i = o + from[s], j = o + to[s];
        n += j - i; r += R[j] - R[i]; g += G[j] - G[i]; b += B[j] - B[i]; q += Q[j] - Q[i]; e += E[j] - E[i];
      }
      if (n < this.size * this.size / 2000) return -Infinity; // too small to draw
      const cell = (v) => Math.min(CUBE - 1, v / n * CUBE | 0);
      shape.fill = this.colors.near[cell(r) + CUBE * (cell(g) + CUBE * cell(b))];
      const c = this.colors.fills[shape.fill].c;
      return e - (q - 2 * (c[0] * r + c[1] * g + c[2] * b) + n * (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]));
    }
    random() {
      const s = this.size, k = s * 0.05 * Math.pow(12, rnd()), x = rnd() * this.w, y = rnd() * this.h, t = this.kinds[rnd() * this.kinds.length | 0];
      for (;;) {
        if (t === "glyph") return { t, v: [x, y, 2 * k, 2 * k, normal() * 0.4], g: this.glyphs[rnd() * this.glyphs.length | 0] };
        const v = t === "tri" ? [x + normal() * k, y + normal() * k, x + normal() * k, y + normal() * k, x + normal() * k, y + normal() * k]
          : [x, y, k * (0.3 + rnd()), k * (0.3 + rnd()), rnd() * Math.PI];
        if (valid({ t, v })) return { t, v };
      }
    }
    mutate({ t, v, g }) {
      const k = this.size * (rnd() < 0.5 ? 0.06 : 0.015), m = 0.06 * this.size, small = this.size * 0.012;
      for (;;) {
        const u = v.slice(), pick = rnd() * 3 | 0, i = t === "tri" ? 2 * pick : pick;
        const move = (a) => { u[a] = clamp(u[a] + normal() * k, -m, this.w + m); u[a + 1] = clamp(u[a + 1] + normal() * k, -m, this.h + m); };
        if (t === "tri") move(i);
        else if (pick === 0) move(0);
        else if (pick === 1 && g) u[2] = u[3] = Math.max(4 * small, u[2] + normal() * k);
        else if (pick === 1) { u[2] = Math.max(small, u[2] + normal() * k); u[3] = Math.max(small, u[3] + normal() * k); }
        else u[4] += normal() * k / this.size * 5;
        if (valid({ t, v: u })) return { t, v: u, g };
      }
    }
    climb(shape, age) { // small changes, keeping each one that helps, until none has for a while
      let best = this.gain(shape);
      for (let i = 0; i < age; i++) { const s = this.mutate(shape), g = this.gain(s); if (g > best) { best = g; shape = s; i = -1; } }
      shape.gain = best;
      return shape;
    }
    // One more shape: the best of some random ones, improved. Repeated from other starts; the best one stays.
    step(random = 60, age = 40, starts = 2) {
      let best = null;
      for (let s = 0; s < starts; s++) {
        let top = null, g = -Infinity;
        for (let i = 0; i < random; i++) { const c = this.random(), v = this.gain(c); if (!top || v > g) { g = v; top = c; } }
        top = this.climb(top, age);
        if (!best || top.gain > best.gain) best = top;
      }
      return best.gain > 0 && this.add(best);
    }
    add(shape) {
      this.cover(shape);
      const { w, t, rows, from, to, E } = this, c = this.colors.fills[shape.fill].c;
      for (let s = 0; s < this.spans; s++) {
        const y = rows[s], o = y * (w + 1), a = from[s], b = to[s];
        const was = E[o + b]; let e = E[o + a];
        for (let x = a, i = 3 * (y * w + a); x < b; x++, i += 3) E[o + x + 1] = e += (c[0] - t[i]) ** 2 + (c[1] - t[i + 1]) ** 2 + (c[2] - t[i + 2]) ** 2;
        for (let x = b + 1, d = e - was; x <= w; x++) E[o + x] += d;
      }
      this.error -= shape.gain;
      this.shapes.push(shape);
      return true;
    }
    // A new picture that looks much like the last: start from the same shapes and let each adapt a little. A shape goes
    // only if it makes the picture worse. When the match falls behind what it was, the shapes that help least go too,
    // which makes room for new ones. After a change of scene everything starts over.
    // full: all shapes wanted are there. Only then are weak ones replaced, or a slow phone would lose more than it adds.
    // late(): true when time is up; the remaining shapes then stay as they are.
    follow(late = () => false, full = true, age = 3) {
      const old = this.shapes, was = this.match;
      this.best = full ? Math.max(was, (this.best || 0) - 0.001) : 0; // forgets slowly: some pictures are harder than others
      const renew = full ? Math.min(12, old.length >> 3, Math.round((this.best - was) * 800)) : 0, weak = new Set(renew ? [...old].sort((a, b) => a.gain - b.gain).slice(0, renew) : []);
      this.clear();
      for (const s of old) {
        if (weak.has(s)) continue;
        const n = this.climb({ t: s.t, v: s.v, g: s.g }, late() ? 0 : age);
        if (n.gain > 0) this.add(n);
      }
      if (this.match < was - 0.08) { this.clear(); this.best = 0; }
    }
    get match() { return 1 - Math.sqrt(Math.max(0, this.error) / (3 * this.w * this.h)); } // 1: every pixel right
  }

  // ---------------- lines of a fill ----------------
  // look: { spacing: mm between lines at the darkest step, outlines }
  function hatches(shape, inks, look) { // [{ pen, angle, gap }]
    const { steps, pens } = INKS[inks], { levels } = palette(inks).fills[shape.fill];
    // The darkest pen's lines run along the shape: the longest side of a triangle, the long axis of the others, the
    // baseline of a letter. The other pens cross them at a fixed angle.
    const v = shape.v, first = pens[pens.length - 1][2]; let turn = 0;
    if (shape.t === "tri") { let far = 0; for (let i = 0; i < 6; i += 2) { const x = v[(i + 2) % 6] - v[i], y = v[(i + 3) % 6] - v[i + 1], d = Math.hypot(x, y); if (d > far) { far = d; turn = Math.atan2(y, x); } } }
    else turn = v[4] + (v[3] > v[2] ? Math.PI / 2 : 0);
    return levels.flatMap((l, pen) => (l ? [{ pen, angle: (pens[pen][2] - first) * Math.PI / 180 + turn, gap: look.spacing * steps / l }] : []));
  }
  const darkest = (inks) => INKS[inks].pens.length - 1;

  // ---------------- preview: paint the shapes over each other ----------------
  // k: screen pixels per mm. mm: mm per pixel of the model. The drawing area is dw x dh mm.
  function paint(c, model, look, k, mm, dw, dh, paper) {
    const { inks } = model, { pens } = INKS[inks], base = c.getTransform(), tiles = {};
    const tile = (pen, gap) => tiles[pen + "/" + gap] || (tiles[pen + "/" + gap] = (() => {
      const cv = document.createElement("canvas"), x = cv.getContext("2d"), n = cv.width = Math.max(2, Math.round(gap * k));
      cv.height = 4; x.fillStyle = pens[pen][1]; const line = Math.max(1, PEN * n / gap); x.fillRect((n - line) / 2, 0, line, 4);
      return { p: c.createPattern(cv, "repeat"), s: gap / n };
    })());
    c.save(); c.beginPath(); c.rect(0, 0, dw, dh); c.clip();
    c.fillStyle = paper; c.fillRect(0, 0, dw, dh);
    c.lineWidth = Math.max(PEN, 1 / k); c.lineJoin = "round"; c.strokeStyle = pens[darkest(inks)][1];
    for (const s of model.shapes) {
      const path = new Path2D();
      for (const p of outline(s, 40)) { path.moveTo(p[0] * mm, p[1] * mm); for (let i = 2; i < p.length; i += 2) path.lineTo(p[i] * mm, p[i + 1] * mm); path.closePath(); }
      c.fillStyle = paper; c.fill(path);
      if (pens.length > 1) c.globalCompositeOperation = "multiply";
      for (const { pen, angle, gap } of hatches(s, inks, look)) {
        const { p: pattern, s: scale } = tile(pen, gap);
        pattern.setTransform(new DOMMatrix().rotate(angle * 180 / Math.PI + 90).scale(scale).translate(-0.5 / scale * gap, 0));
        c.fillStyle = pattern; c.fill(path);
      }
      c.globalCompositeOperation = "source-over";
      if (look.outlines) c.stroke(path);
    }
    c.restore(); c.setTransform(base);
  }

  // The same picture for the moving preview, much faster with many letters: first which shape is on top at each pixel,
  // then every pixel gets its color once. W, H: size in pixels. paper: its color, as #rrggbb. Returns a canvas; it is used again the next time.
  let quick = null;
  const STEPS = 16, PHASES = 64, mixes = {};
  function mixed(inks, paper) { // the color of every combination of how much each pen covers a pixel, in steps of 1 / (STEPS - 1)
    const key = inks + paper; if (mixes[key]) return mixes[key];
    const { pens } = INKS[inks], out = new Uint32Array(STEPS ** pens.length), parse = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), rgb = pens.map(([, c]) => parse(c).map((v) => v / 255));
    for (let i = 0; i < out.length; i++) {
      const c = parse(paper);
      rgb.forEach((ink, p) => { const cover = (Math.floor(i / STEPS ** p) % STEPS) / (STEPS - 1); for (let j = 0; j < 3; j++) c[j] *= 1 - cover * (1 - ink[j]); });
      out[i] = (255 << 24 | Math.round(c[2]) << 16 | Math.round(c[1]) << 8 | Math.round(c[0])) >>> 0;
    }
    return (mixes[key] = out);
  }
  function bitmap(model, look, mm, W, H, paper) {
    if (!quick || quick.w !== W || quick.h !== H) { const image = new ImageData(W, H); quick = new Rows(W, H); quick.image = image; quick.c = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); quick.c.canvas.width = W; quick.c.canvas.height = H; quick.px = new Uint32Array(image.data.buffer); quick.top = new Uint16Array(W * H); }
    const { px, top, rows, from, to } = quick, { inks, shapes } = model, color = mixed(inks, paper), zoom = W / model.w, k = zoom / mm; // k: pixels per mm
    const half = Math.max(PEN, 1 / k) / 2, ink = color[(STEPS - 1) * STEPS ** darkest(inks)];
    top.fill(0);
    shapes.forEach((s, i) => {
      const any = s.t === "glyph"; quick.fill(outline(s, any && s.v[2] * zoom < 40 ? 20 : 40).map((p) => p.map((v) => v * zoom)), any);
      for (let n = 0; n < quick.spans; n++) { const o = rows[n] * W; top.fill(i + 1, o + from[n], o + to[n]); }
    });
    // For each shape and pen: how fast its lines pass along a row and down, and the coverage at each point between two lines.
    const looks = [null, ...shapes.map((s) => hatches(s, inks, look).map(({ pen, angle, gap }) => {
      const cover = new Uint16Array(PHASES), weight = STEPS ** pen, even = Math.min(1, 2 * half / gap);
      const sharp = clamp((gap * k - 2) / 1.5, 0, 1); // lines about 2 pixels apart would flicker as wide stripes: an even tone instead
      for (let i = 0; i < PHASES; i++) { const d = Math.min(i, PHASES - i) / PHASES * gap; cover[i] = weight * Math.round((even + sharp * (clamp(0.5 + (half - d) * k, 0, 1) - even)) * (STEPS - 1)); }
      return { dx: -Math.sin(angle) / k / gap * PHASES, dy: Math.cos(angle) / k / gap * PHASES, cover };
    }))];
    for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W;) {
      const id = top[o]; let end = o + 1; const stop = o + W - x; while (end < stop && top[end] === id) end++;
      const pens = id ? looks[id] : [], a = pens[0], b = pens[1];
      if (!a) px.fill(color[0], o, end);
      else if (pens.length <= 2) { // nearly always
        let u = (x + 0.5) * a.dx + (y + 0.5) * a.dy, v = b ? (x + 0.5) * b.dx + (y + 0.5) * b.dy : 0; const c = a.cover, e = b ? b.cover : NONE, du = a.dx, dv = b ? b.dx : 0;
        for (let i = o; i < end; i++, u += du, v += dv) px[i] = color[c[Math.floor(u) & (PHASES - 1)] + e[Math.floor(v) & (PHASES - 1)]];
      } else for (let i = o, X = x + 0.5; i < end; i++, X++) { let n = 0; for (const p of pens) n += p.cover[Math.floor(X * p.dx + (y + 0.5) * p.dy) & (PHASES - 1)]; px[i] = color[n]; }
      if (look.outlines) {
        if (x) px[o] = ink;
        if (y) for (let i = o; i < end; i++) if (top[i - W] !== id) px[i] = ink;
      }
      x += end - o; o = end;
    }
    quick.c.putImageData(quick.image, 0, 0); // not on the visible canvas: on a phone that left parts of an older picture there
    return quick.c.canvas;
  }
  const NONE = new Uint16Array(PHASES);

  // ---------------- camera pictures ----------------
  // Camera pictures: the graphics chip shrinks them and hands them over when it is ready, which takes a while on phones.
  // The middle of the picture is used, in the shape of w x h. Returns null without WebGL 2.
  // Meanwhile the page goes on. ask() starts this, get() returns the pixels or null while they are not there yet.
  function reader() {
    const gl = document.createElement("canvas").getContext("webgl2", { alpha: false, antialias: false, depth: false }); if (!gl) return null;
    const make = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; }, program = gl.createProgram();
    gl.attachShader(program, make(gl.VERTEX_SHADER, "#version 300 es\nuniform vec2 part; out vec2 at; void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(p * 2.0 - 1.0, 0, 1); at = 0.5 + (p - 0.5) * part; }"));
    gl.attachShader(program, make(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float; uniform sampler2D picture; in vec2 at; out vec4 color; void main() { color = texture(picture, at); }"));
    gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const part = gl.getUniformLocation(program, "part"), full = gl.createTexture(), tiny = gl.createTexture(), frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    let sync = null, since = 0, late = 0, bad = "", good = 0, buffer = null, w = 0, h = 0, px = null;
    const forget = () => { if (sync) gl.deleteSync(sync); sync = null; };
    return {
      ok: () => !bad && !gl.isContextLost(), busy: () => !!sync, forget,
      say: () => `${good} pictures through webgl2, ${late} without a ready signal${bad ? ", then given up: " + bad : ""}${gl.isContextLost() ? ", context lost" : ""}`,
      fail(why) { bad = why; forget(); }, // from now on through a canvas
      ask(source, sw, sh, mw, mh, mirrored = false) {
        if (mw !== w || mh !== h) {
          w = mw; h = mh; px = new Uint8Array(w * h * 4);
          gl.bindTexture(gl.TEXTURE_2D, tiny); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tiny, 0); gl.viewport(0, 0, w, h);
        }
        gl.bindTexture(gl.TEXTURE_2D, full); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); // averages when shrinking
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const s = Math.min(sw / w, sh / h); gl.uniform2f(part, (mirrored ? -1 : 1) * w * s / sw, h * s / sh); gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (buffer) gl.deleteBuffer(buffer); // a new one each time: Chrome's fast way does not work with one that is used again
        buffer = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, px.length, gl.STREAM_READ);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0); sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); since = performance.now();
        if (!sync) throw new Error("no sync, error " + gl.getError());
      },
      get() {
        if (!sync) return null;
        const wait = gl.clientWaitSync(sync, gl.SYNC_FLUSH_COMMANDS_BIT, 0), ready = wait === gl.ALREADY_SIGNALED || wait === gl.CONDITION_SATISFIED;
        // The signal never comes on some phones. Then the pixels are fetched anyway after a while, which waits for them if it has to.
        if (!ready && performance.now() - since < (late ? 40 : 150)) return null;
        if (!ready) late++;
        forget(); px.fill(0); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
        if (px[3] !== 255) throw new Error("no pixels, error " + gl.getError()); // a picture has no see-through pixels
        good++; return { px, w, h };
      }
    };
  }

  // ---------------- saving: the visible parts of every line ----------------
  // Where the line from (x, y) along (dx, dy) is inside a convex shape between a and b, as [[from, to]].
  function inside(edges, x, y, dx, dy, a, b) {
    for (let i = 0; i < edges.length; i += 3) {
      const d = edges[i] * dx + edges[i + 1] * dy, o = edges[i] * x + edges[i + 1] * y - edges[i + 2]; // inside: o + s * d <= 0
      if (Math.abs(d) < 1e-12) { if (o > 0) return []; continue; }
      const s = -o / d;
      if (d > 0) { if (s < b) b = s; } else if (s > a) a = s;
      if (a >= b) return [];
    }
    return [[a, b]];
  }
  // The same for any outlines: there can be several stretches.
  function insideAny(outlines, x, y, dx, dy, from, to) {
    const hits = [];
    for (const p of outlines) for (let i = 0, k = p.length - 2; i < p.length; k = i, i += 2) {
      const a = (p[k + 1] - y) * dx - (p[k] - x) * dy, b = (p[i + 1] - y) * dx - (p[i] - x) * dy; // distances from the line
      if (a < 0 === b < 0) continue;
      const m = a / (a - b), hx = p[k] + m * (p[i] - p[k]), hy = p[k + 1] + m * (p[i + 1] - p[k + 1]);
      hits.push([(hx - x) * dx + (hy - y) * dy, a < 0 ? 1 : -1]);
    }
    return windings(hits).map(([a, b]) => [Math.max(a, from), Math.min(b, to)]).filter(([a, b]) => b > a);
  }
  function solidOf(outlines, any) { // ready for clipping: a convex shape as half planes, and the box around it
    const box = [Infinity, Infinity, -Infinity, -Infinity], p = outlines[0], edges = [];
    for (const q of outlines) for (let i = 0; i < q.length; i += 2) { box[0] = Math.min(box[0], q[i]); box[1] = Math.min(box[1], q[i + 1]); box[2] = Math.max(box[2], q[i]); box[3] = Math.max(box[3], q[i + 1]); }
    if (any) return { outlines, box, inside: (...line) => insideAny(outlines, ...line) };
    let area = 0;
    for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; area += p[i] * p[j + 1] - p[j] * p[i + 1]; }
    const turn = area > 0 ? 1 : -1;
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ex = p[j] - p[i], ey = p[j + 1] - p[i + 1], l = Math.hypot(ex, ey) || 1, nx = turn * ey / l, ny = -turn * ex / l;
      edges.push(nx, ny, nx * p[i] + ny * p[i + 1]);
    }
    return { outlines, box, inside: (...line) => inside(edges, ...line) };
  }
  // Returns [{ pen, pts: [x, y, x, y] }] in mm from the corner of the drawing area.
  function lines(model, look, mm, dw, dh) {
    const { inks } = model, out = [], sheet = solidOf([[0, 0, dw, 0, dw, dh, 0, dh]]), joined = new Map();
    const solid = model.shapes.map((s) => solidOf(outline(s, 64).map((p) => p.map((v) => v * mm)), s.t === "glyph"));
    // Cuts one straight line down to what no later shape hides.
    const visible = (i, x, y, dx, dy, a, b, emit) => {
      let parts = sheet.inside(x, y, dx, dy, a, b);
      for (let j = i + 1; j < solid.length && parts.length; j++) {
        const { box } = solid[j], s = parts[0][0], e = parts[parts.length - 1][1], xs = x + s * dx, xe = x + e * dx, ys = y + s * dy, ye = y + e * dy;
        if (Math.max(xs, xe) < box[0] || Math.min(xs, xe) > box[2] || Math.max(ys, ye) < box[1] || Math.min(ys, ye) > box[3]) continue;
        for (const cut of solid[j].inside(x, y, dx, dy, s, e)) parts = parts.flatMap(([p, q]) => (cut[1] <= p || cut[0] >= q ? [[p, q]] : [[p, cut[0]], [cut[1], q]].filter(([u, v]) => v - u > 1e-9)));
      }
      for (const [p, q] of parts) emit(p, q);
    };
    model.shapes.forEach((shape, i) => {
      const { outlines } = solid[i];
      for (const { pen, angle, gap } of hatches(shape, inks, look)) {
        const dx = Math.cos(angle), dy = Math.sin(angle); let lo = Infinity, hi = -Infinity;
        for (const p of outlines) for (let k = 0; k < p.length; k += 2) { const v = p[k + 1] * dx - p[k] * dy; if (v < lo) lo = v; if (v > hi) hi = v; }
        for (let n = Math.ceil(lo / gap); n * gap <= hi; n++) {
          const x = -dy * n * gap, y = dx * n * gap;
          // Neighbors with the same lines share them: collected first, so that pieces that touch become one.
          for (const [from, to] of solid[i].inside(x, y, dx, dy, -1e6, 1e6)) visible(i, x, y, dx, dy, from, to, (a, b) => {
            const key = [pen, angle.toFixed(6), gap.toFixed(6), n].join(), row = joined.get(key) || { pen, x, y, dx, dy, back: n & 1, parts: [] };
            joined.set(key, row); row.parts.push([a, b]);
          });
        }
      }
      if (look.outlines) for (const p of outlines) for (let k = 0; k < p.length; k += 2) {
        const m = (k + 2) % p.length, ex = p[m] - p[k], ey = p[m + 1] - p[k + 1], l = Math.hypot(ex, ey); if (l < 1e-9) continue;
        visible(i, p[k], p[k + 1], ex / l, ey / l, 0, l, (a, b) => {
          const q = [p[k] + a * ex / l, p[k + 1] + a * ey / l, p[k] + b * ex / l, p[k + 1] + b * ey / l], was = out[out.length - 1];
          if (was && was.shape === i && Math.hypot(was.pts[was.pts.length - 2] - q[0], was.pts[was.pts.length - 1] - q[1]) < 1e-6) was.pts.push(q[2], q[3]);
          else out.push({ pen: darkest(inks), pts: q, shape: i });
        });
      }
    });
    const fill = [];
    for (const { pen, x, y, dx, dy, back, parts } of joined.values()) {
      parts.sort((a, b) => a[0] - b[0]);
      const runs = [];
      for (const [a, b] of parts) { const r = runs[runs.length - 1]; if (r && a - r[1] < 0.02) r[1] = Math.max(r[1], b); else runs.push([a, b]); }
      for (const [a, b] of runs) if (b - a > PEN) { const [s, e] = back ? [b, a] : [a, b]; fill.push({ pen, pts: [x + s * dx, y + s * dy, x + e * dx, y + e * dy] }); } // shorter ones would be dots
    }
    return fill.concat(out);
  }

  return { PEN, INKS, KINDS, Model, glyphs, palette, outline, hatches, paint, bitmap, reader, lines };
})();
