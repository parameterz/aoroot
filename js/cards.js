// Sketched result cards (rough.js). Numbers are never carried by the sketch alone:
// every value drawn here is also in the table above it.
// Fixed seeds per row, so redraws (unit switch, what-if) don't make the lines wobble.

import rough from "../vendor/rough.esm.js";
import { CHIP_TEXT } from "../lib/describe.js";

const SVGNS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, text) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
}

/** Wrap a rough.js node in a <g class=…> so it takes its colour from the theme (currentColor). */
function put(svg, cls, node) {
  const g = el("g", { class: cls });
  g.appendChild(node);
  svg.appendChild(g);
  return g;
}

/** Round the axis out to tidy steps. */
function niceDomain(values, minSpan) {
  let lo = Math.min(100 - minSpan / 2, ...values);
  let hi = Math.max(100 + minSpan / 2, ...values);
  const step = hi - lo > 80 ? 20 : 10;
  lo = Math.floor((lo - 2) / step) * step;
  hi = Math.ceil((hi + 2) / step) * step;
  return { lo, hi, step };
}

/** Width of a text string in this SVG (falls back to an estimate when it can't be measured). */
function textWidth(svg, str, cls) {
  const t = el("text", { class: cls, x: -9999, y: -9999 }, str);
  svg.appendChild(t);
  let w = 0;
  try { w = t.getComputedTextLength(); } catch { /* not rendered */ }
  t.remove();
  return w || str.length * (cls.includes("ref") ? 7.4 : 6.2);
}

/**
 * Component chips for one row, left to right from x (vertical centre cy).
 * comps: componentsOf(model); extrap: chip keys whose input is outside the study's range.
 * Returns the width used. With draw = false, only measures.
 */
function drawChips(svg, parent, x, cy, comps, extrap = [], draw = true) {
  const chips = [];
  for (const k of comps.size) chips.push({ text: (comps.ratio ? "÷" : "") + CHIP_TEXT[k], cls: "chip", key: k });
  if (!comps.size.length) chips.push({ text: "no body size", cls: "chip none" });
  if (comps.age) chips.push(comps.age.kind === "eq"
    ? { text: "age", cls: "chip age", key: "age" }
    : { text: `age ${comps.age.text}`, cls: "chip band", key: "age" });
  // An input outside the study's range with no chip of its own (e.g. age validity on a ratio model).
  for (const k of extrap) if (!chips.some((c) => c.key === k)) chips.push({ text: `${CHIP_TEXT[k] ?? k}?`, cls: "chip", key: k, extraOnly: true });
  if (comps.tag) chips.push({ text: comps.tag, cls: "chiptag" });
  let cx = x;
  for (const c of chips) {
    const tw = textWidth(svg, c.text, "chiptxt");
    const tag = c.cls === "chiptag";
    const w = tag ? tw + 2 : tw + 10;
    if (draw) {
      const g = el("g", { class: c.cls + (c.key && extrap.includes(c.key) ? " warn" : "") });
      if (!tag) g.appendChild(el("rect", { x: cx, y: cy - 8, width: w, height: 16, rx: 4 }));
      g.appendChild(el("text", { x: cx + (tag ? 1 : 5), y: cy + 4, class: "chiptxt" }, c.text));
      if (c.key && extrap.includes(c.key)) g.appendChild(el("title", {}, `This patient is outside the study's ${c.key === "ht" ? "height" : c.key === "wt" ? "weight" : c.key === "bsa" ? "BSA" : c.key === "bmi" ? "BMI" : "age"} range`));
      parent.appendChild(g);
    }
    cx += w + 4;
  }
  return cx - x - (chips.length ? 4 : 0);
}

/**
 * Percent-of-predicted card: one row per model, shared axis, grouped by reference.
 * rows: [{ ref, refId, groupStart, comps, extrap, title, aria, pct, lo, hi, outside, extrapolated, dim }]
 *   ref: reference name, shown on the group's first row only; refId: registry id (rows are
 *   buttons that open that reference's details sheet; aria: their accessible name);
 *   comps: componentsOf(model);
 *   lo/hi: normal range as % of predicted (null = no published range); dim: filtered out;
 *   unadj: no body-size term (range drawn as an open outline, not hatched).
 */
export function drawPctCard(svg, rows) {
  // Draw at the element's real width so text stays a fixed size; narrow screens put
  // the reference and chips above each line instead of to the left.
  const W = Math.max(320, Math.round(svg.getBoundingClientRect().width) || 760);
  const narrow = W < 600;
  svg.setAttribute("viewBox", `0 0 ${W} 100`);
  svg.replaceChildren();

  const refW = Math.max(0, ...rows.map((r) => (r.ref ? textWidth(svg, r.ref, "lbl ref") : 0)));
  const chipsW = Math.max(0, ...rows.map((r) => drawChips(svg, svg, 0, 0, r.comps, r.extrap, false)));
  const chipX = refW + 12;
  const rowH = narrow ? 44 : 32, top = narrow ? 6 : 12, padR = narrow ? 16 : 28;
  const labelW = narrow ? 12 : chipX + chipsW + 22;
  const groupGap = 6;
  const groups = rows.filter((r, i) => r.groupStart && i > 0).length;
  const axisGap = 10, axisH = 36;
  const plotBottom = top + rows.length * rowH + groups * groupGap;
  const H = plotBottom + axisGap + axisH;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const vals = rows.flatMap((r) => [r.lo, r.hi, r.pct]).filter((v) => v != null);
  const { lo, hi, step } = niceDomain(vals, 30);
  const X = (v) => labelW + ((v - lo) / (hi - lo)) * (W - labelW - padR);
  const R = rough.svg(svg);

  // 100% of predicted: a dashed guide through every row (per row on narrow screens,
  // where the labels sit above the lines).
  if (!narrow)
    put(svg, "g-rule", R.line(X(100), top - 4, X(100), plotBottom + 2,
      { stroke: "currentColor", strokeWidth: 0.9, roughness: 0.5, strokeLineDash: [5, 5], seed: 3 }));

  // A reference name dims only when every one of its rows is filtered out.
  const groupDim = [];
  rows.forEach((r, i) => { groupDim[i] = r.groupStart || i === 0 ? true : groupDim[i - 1]; });
  for (let i = 0, start = 0; i < rows.length; i++) {
    if (rows[i].groupStart) start = i;
    if (!rows[i].dim) groupDim[start] = false;
  }

  let y = top;
  rows.forEach((r, i) => {
    if (r.groupStart && i > 0) {
      y += groupGap;
      put(svg, "g-sep", R.line(0, y - groupGap / 2 - 1, W - padR, y - groupGap / 2 - 1,
        { stroke: "currentColor", strokeWidth: 0.6, roughness: 0.4, seed: 70 + i }));
    }
    const cy = y + (narrow ? 30 : rowH / 2);
    y += rowH;
    const seed = 17 + i * 13;
    const g = el("g", { class: "prow" + (r.dim ? " dim" : ""), "data-ref": r.refId ?? "" });
    if (r.refId && !r.dim) {
      g.setAttribute("role", "button");
      g.setAttribute("tabindex", "0");
      g.setAttribute("aria-expanded", "false");
      if (r.aria) g.setAttribute("aria-label", r.aria);
    }
    svg.appendChild(g);
    if (r.title) g.appendChild(el("title", {}, r.title));
    // The reference name sits outside the row's group so it follows the whole group, not this row.
    const refLabel = (x, ty) => {
      const rg = el("g", { class: "prow plabel" + (groupDim[i] ? " dim" : ""), "data-ref": r.refId ?? "" });
      rg.appendChild(el("text", { x, y: ty, class: "lbl ref" }, r.ref));
      svg.appendChild(rg);
    };
    // Invisible hit area: the whole row band (label, chips and line) takes the tap and
    // shows the tooltip; filled when the row is selected.
    g.appendChild(el("rect", { x: 0, y: cy - rowH / 2, width: W - padR + 8, height: rowH, rx: 6, class: "hit" }));

    if (narrow) {
      let x = labelW;
      if (r.ref) { refLabel(x, cy - 14); x += textWidth(svg, r.ref, "lbl ref") + 8; }
      drawChips(svg, g, x, cy - 18, r.comps, r.extrap);
    } else {
      if (r.ref) refLabel(0, cy + 4.5);
      drawChips(svg, g, chipX, cy, r.comps, r.extrap);
    }

    // Normal range: hatched band (an open dashed outline for unadjusted, sex-only ranges).
    if (r.lo != null && r.hi != null) {
      put(g, "g-band", R.rectangle(X(r.lo), cy - 8, X(r.hi) - X(r.lo), 16, r.unadj
        ? { stroke: "currentColor", strokeWidth: 1, strokeLineDash: [4, 3], roughness: 1, seed }
        : { stroke: "none", fill: "currentColor", fillStyle: "hachure", hachureGap: 3.5, fillWeight: 1.1, hachureAngle: -41, roughness: 1.3, seed }));
      for (const v of [r.lo, r.hi])
        put(g, "g-rule", R.line(X(v), cy - 9, X(v), cy + 9, { stroke: "currentColor", strokeWidth: 1.1, roughness: 0.6, seed: seed + 2 }));
    } else {
      g.appendChild(el("text", { x: X(hi) - 2, y: cy + 4, "text-anchor": "end", class: "note" }, "no published range"));
    }
    if (narrow)
      put(g, "g-rule", R.line(X(100), cy - 11, X(100), cy + 11,
        { stroke: "currentColor", strokeWidth: 0.9, roughness: 0.4, strokeLineDash: [4, 4], seed: seed + 9 }));
    // Baseline.
    put(g, "g-rule", R.line(X(lo), cy, X(hi), cy, { stroke: "currentColor", strokeWidth: 0.7, roughness: 0.8, bowing: 1, seed: seed + 1 }));
    // Patient: hollow when an input is outside the study's range.
    if (r.pct != null) {
      const hollow = r.extrap?.length > 0;
      put(g, "g-dot" + (r.outside ? " out" : ""), R.circle(X(Math.min(Math.max(r.pct, lo), hi)), cy, hollow ? 11 : 12,
        hollow
          ? { stroke: "currentColor", strokeWidth: 2.2, roughness: 1, seed: seed + 5 }
          : { stroke: "currentColor", strokeWidth: 1.4, fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: seed + 5 }));
    }
  });

  // Axis.
  const ay = plotBottom + axisGap;
  put(svg, "g-rule", R.line(X(lo), ay, X(hi), ay, { stroke: "currentColor", strokeWidth: 1, roughness: 0.7, bowing: 1.2, seed: 5 }));
  const tickStep = narrow && (hi - lo) / step > 6 ? step * 2 : step;
  for (let v = lo; v <= hi + 1e-9; v += tickStep) {
    put(svg, "g-rule", R.line(X(v), ay - (v === 100 ? 6 : 4), X(v), ay + (v === 100 ? 6 : 4),
      { stroke: "currentColor", strokeWidth: v === 100 ? 1.3 : 0.9, roughness: 0.6, seed: 40 + v }));
    svg.appendChild(el("text", { x: X(v), y: ay + 22, "text-anchor": "middle", class: "tick" + (v === 100 ? " hundred" : "") }, `${v}%`));
  }
}

/** Small legend swatches (hatched band, dot) drawn with the same strokes. */
export function drawLegend(container) {
  const mk = (cls, fn) => {
    const s = el("svg", { viewBox: "0 0 26 16", width: 26, height: 16, "aria-hidden": "true" });
    put(s, cls, fn(rough.svg(s)));
    return s;
  };
  container.querySelector("[data-lg=band]")?.replaceChildren(mk("g-band", (rc) =>
    rc.rectangle(2, 2, 22, 12, { stroke: "none", fill: "currentColor", fillStyle: "hachure", hachureGap: 3, hachureAngle: -41, seed: 9 })));
  container.querySelector("[data-lg=dot]")?.replaceChildren(mk("g-dot", (rc) =>
    rc.circle(13, 8, 11, { stroke: "currentColor", fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: 7 })));
  container.querySelector("[data-lg=hollow]")?.replaceChildren(mk("g-dot", (rc) =>
    rc.circle(13, 8, 10, { stroke: "currentColor", strokeWidth: 2, roughness: 1, seed: 6 })));
  container.querySelector("[data-lg=out]")?.replaceChildren(mk("g-dot out", (rc) =>
    rc.circle(13, 8, 11, { stroke: "currentColor", fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: 8 })));
}

/** Split a series into runs of consecutive points with the same `extrap` flag (null = gap). */
function runs(pts, key) {
  const out = [];
  let cur = null;
  for (const p of pts) {
    if (!p || p[key] == null) { cur = null; continue; }
    if (!cur || cur.extrap !== p.extrap) {
      const prev = cur?.pts.at(-1);
      cur = { extrap: p.extrap, pts: prev ? [prev] : [] };   // join runs without a gap
      out.push(cur);
    }
    cur.pts.push(p);
  }
  return out;
}

/**
 * Patient-on-the-curve card.
 * series: [{ label, colorIndex, hidden, unadj, pts: [{ x, pred, uln, extrap } | null] }]
 *   unadj: no body-size term (predicted drawn dotted; flat against height)
 * patient: { x, y }   (y in mm)   xLabel: axis title   opts: { height } (px; default by width)
 */
export function drawCurveCard(svg, series, patient, xLabel, fmtY = (v) => `${v}`, opts = {}) {
  const W = Math.max(280, Math.round(svg.getBoundingClientRect().width) || 760);
  const narrow = W < 600;
  const H = opts.height ?? (narrow ? 300 : 380);
  const m = { l: narrow ? 40 : 56, r: 16, t: 14, b: 46 };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();
  const R = rough.svg(svg);

  const shown = series.filter((s) => !s.hidden);
  const xs = series.flatMap((s) => s.pts.filter(Boolean).map((p) => p.x));
  if (!shown.length) { svg.appendChild(el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "note" }, "all references hidden: tap one below")); return; }
  const ys = shown.flatMap((s) => s.pts.filter(Boolean).flatMap((p) => [p.pred, p.uln].filter((v) => v != null)));
  ys.push(patient.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const yStep = 5;
  const y0 = Math.floor((Math.min(...ys) - 1) / yStep) * yStep, y1 = Math.ceil((Math.max(...ys) + 1) / yStep) * yStep;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);

  // Axes and light grid.
  const xStep = x1 - x0 > 50 ? 10 : 5;
  for (let v = Math.ceil(y0 / yStep) * yStep; v <= y1; v += yStep) {
    svg.appendChild(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
    svg.appendChild(el("text", { x: m.l - 8, y: Y(v) + 5, "text-anchor": "end", class: "tick" }, fmtY(v)));
  }
  for (let v = Math.ceil(x0 / xStep) * xStep; v <= x1; v += xStep * (narrow ? 2 : 1))
    svg.appendChild(el("text", { x: X(v), y: H - m.b + 20, "text-anchor": "middle", class: "tick" }, `${v}`));
  put(svg, "g-rule", R.line(m.l, H - m.b, W - m.r, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 2 }));
  put(svg, "g-rule", R.line(m.l, m.t, m.l, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 4 }));
  svg.appendChild(el("text", { x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle", class: "axis" }, xLabel));

  // Patient's x: faint vertical guide.
  svg.appendChild(el("line", { x1: X(patient.x), x2: X(patient.x), y1: m.t, y2: H - m.b, class: "guide" }));

  // Series: predicted (solid) and upper limit (dashed); faded outside the study range.
  shown.forEach((s, i) => {
    const seed = 101 + s.colorIndex * 31;
    for (const key of ["pred", "uln"]) {
      for (const run of runs(s.pts, key)) {
        if (run.pts.length < 2) continue;
        const cls = `g-c${s.colorIndex}` + (run.extrap ? " extrap" : "") + (s.unadj ? " unadj" : "");
        const pts = run.pts.map((p) => [X(p.x), Y(p[key])]);
        let g;
        if (key === "pred") {
          g = put(svg, cls, R.linearPath(pts, s.unadj
            ? { stroke: "currentColor", strokeWidth: 2, roughness: 0.4, bowing: 0.3, strokeLineDash: [2, 5], seed: seed + 7 }
            : { stroke: "currentColor", strokeWidth: 2, roughness: 0.55, bowing: 0.6, seed }));
        } else {
          // Upper limit: one continuous dashed path (rough.js restarts dashes on every segment).
          g = el("g", { class: cls });
          g.appendChild(el("path", { d: "M" + pts.map((q) => q.map((v) => v.toFixed(1)).join(",")).join("L"), class: "uln" }));
          svg.appendChild(g);
        }
        g.appendChild(el("title", {}, `${s.label}: ${key === "pred" ? "predicted" : "upper limit of normal"}`));
      }
    }
  });

  // Patient dot + label.
  put(svg, "g-dot", R.circle(X(patient.x), Y(patient.y), 13, { stroke: "currentColor", strokeWidth: 1.4, fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: 9 }));
  const right = X(patient.x) < W - 120;
  svg.appendChild(el("text", { x: X(patient.x) + (right ? 12 : -12), y: Y(patient.y) - 10, "text-anchor": right ? "start" : "end", class: "pt" }, patient.label));
}

/**
 * Risk-threshold card: diameter vs height.
 * lines:    [{ id, kind: "risk"|"surgery", label, pts: [{x, y}] }]   (y mm; absent where the rule doesn't apply)
 * envelope: [{ x, lo, hi }]   range of the references' upper limits of normal (mm)
 * patient:  { x, y, label }   cross: { x, y, label } | null
 */
export function drawThresholdCard(svg, { lines, envelope, patient, cross, xRange }, fmtY = (v) => `${v}`) {
  const W = Math.max(320, Math.round(svg.getBoundingClientRect().width) || 760);
  const narrow = W < 600;
  const H = narrow ? 320 : 400;
  const m = { l: narrow ? 40 : 56, r: narrow ? 74 : 170, t: 14, b: 46 };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();
  const R = rough.svg(svg);

  const [x0, x1] = xRange;
  const ys = [patient.y, ...envelope.flatMap((e) => [e.lo, e.hi]), ...lines.flatMap((l) => l.pts.map((p) => p.y))];
  const y0 = Math.floor((Math.min(...ys) - 2) / 5) * 5, y1 = Math.ceil((Math.max(...ys) + 2) / 5) * 5;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);

  for (let v = y0; v <= y1; v += 5) {
    svg.appendChild(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
    svg.appendChild(el("text", { x: m.l - 8, y: Y(v) + 5, "text-anchor": "end", class: "tick" }, fmtY(v)));
  }
  for (let v = Math.ceil(x0 / 10) * 10; v <= x1; v += narrow ? 20 : 10)
    svg.appendChild(el("text", { x: X(v), y: H - m.b + 20, "text-anchor": "middle", class: "tick" }, `${v}`));
  put(svg, "g-rule", R.line(m.l, H - m.b, W - m.r, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 2 }));
  put(svg, "g-rule", R.line(m.l, m.t, m.l, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 4 }));
  svg.appendChild(el("text", { x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle", class: "axis" }, "Height (cm)"));

  // Upper limits of normal across the references: hatched band.
  if (envelope.length > 1) {
    const poly = [...envelope.map((e) => [X(e.x), Y(e.hi)]), ...envelope.slice().reverse().map((e) => [X(e.x), Y(e.lo)])];
    put(svg, "g-band", R.polygon(poly, { stroke: "none", fill: "currentColor", fillStyle: "hachure", hachureGap: 4, fillWeight: 1, hachureAngle: -41, roughness: 1, seed: 21 }));
  }

  // Threshold lines, labelled at the right edge (labels nudged apart so they don't collide).
  const labels = [];
  lines.forEach((l, i) => {
    if (l.pts.length < 2) return;
    const pts = l.pts.map((p) => [X(p.x), Y(p.y)]);
    const G = { risk: "g-risk", normal: "g-norm" };
    const g = el("g", { class: (G[l.kind] ?? "g-surg") + (l.faded ? " faded" : "") });
    g.appendChild(el("path", { d: "M" + pts.map((q) => q.map((v) => v.toFixed(1)).join(",")).join("L"),
      class: "thr" + (l.kind === "risk" ? " risk" : l.kind === "normal" ? " norm" : "") }));
    g.appendChild(el("title", {}, l.label));
    svg.appendChild(g);
    const last = l.pts.at(-1);
    labels.push({ y: Y(last.y), x: X(last.x), text: narrow ? (l.short ?? l.label) : l.label, kind: l.kind, faded: l.faded });
  });
  labels.sort((a, b) => a.y - b.y);
  const gap = narrow ? 13 : 15;
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < gap) labels[i].y = labels[i - 1].y + gap;
  for (const lb of labels)
    svg.appendChild(el("text", { x: W - m.r + 6, y: lb.y + 4, class: "thrlbl " + ({ risk: "risk", normal: "norm" }[lb.kind] ?? "surg") + (narrow ? " small" : "") + (lb.faded ? " faded" : "") }, lb.text));

  // Where Desai's two thresholds agree.
  if (cross && cross.x > x0 && cross.x < x1) {
    put(svg, "g-risk", R.circle(X(cross.x), Y(cross.y), 10, { stroke: "currentColor", strokeWidth: 1.3, roughness: 1.2, seed: 33 }));
    if (!narrow) svg.appendChild(el("text", { x: X(cross.x) - 10, y: Y(cross.y) - 12, "text-anchor": "end", class: "pt note-risk" }, cross.label));
  }

  // Patient.
  svg.appendChild(el("line", { x1: X(patient.x), x2: X(patient.x), y1: m.t, y2: H - m.b, class: "guide" }));
  put(svg, "g-dot", R.circle(X(patient.x), Y(patient.y), 13, { stroke: "currentColor", strokeWidth: 1.4, fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: 9 }));
  const right = X(patient.x) < (W - m.r) - 90;
  svg.appendChild(el("text", { x: X(patient.x) + (right ? 12 : -12), y: Y(patient.y) + 22, "text-anchor": right ? "start" : "end", class: "pt" }, patient.label));
}

/**
 * Explore chart (explore.html): one line per model, color = reference, stroke = method
 * (solid equation · dashed ratio · dotted no body size), faded outside the study's range,
 * labeled at the right end. Returns the x scale so the page can add a crosshair readout.
 *
 * series:  [{ key, label, refIndex, style: "eq"|"ratio"|"abs", pts: [{ x, pred, uln, extrap } | null] }]
 * patient: { x, y, label }        opts: { lines: "uln"|"pred"|"both", xLabel, fmtY, marks: [{ x, label }], height }
 * @returns {{ X, Xinv, plot: { l, r, t, b }, W, H } | null}
 */
export function drawExploreChart(svg, series, patient, opts = {}) {
  const lines = opts.lines ?? "uln";
  const fmtY = opts.fmtY ?? ((v) => `${v}`);
  const W = Math.max(300, Math.round(svg.getBoundingClientRect().width) || 760);
  const narrow = W < 600;
  const H = opts.height ?? (narrow ? 400 : 480);
  const labeled = series.length <= (narrow ? 12 : 18);
  const m = { l: narrow ? 38 : 56, r: labeled ? (narrow ? 112 : 136) : 16, t: opts.marks?.length ? 30 : 14, b: 46 };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();
  const R = rough.svg(svg);
  const keys = lines === "both" ? ["pred", "uln"] : [lines];
  const main = lines === "pred" ? "pred" : "uln";

  if (!series.length) {
    svg.appendChild(el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", class: "note" }, "nothing picked: choose a quick look or a model below"));
    return null;
  }
  const xs = series.flatMap((s) => s.pts.filter(Boolean).map((p) => p.x));
  const ys = series.flatMap((s) => s.pts.filter(Boolean).flatMap((p) => keys.map((k) => p[k]).filter((v) => v != null)));
  ys.push(patient.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const yStep = 5;
  const y0 = Math.floor((Math.min(...ys) - 1) / yStep) * yStep, y1 = Math.ceil((Math.max(...ys) + 1) / yStep) * yStep;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Xinv = (px) => x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);

  // Axes and light grid.
  for (let v = Math.ceil(y0 / yStep) * yStep; v <= y1; v += yStep) {
    svg.appendChild(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
    svg.appendChild(el("text", { x: m.l - 8, y: Y(v) + 5, "text-anchor": "end", class: "tick" }, fmtY(v)));
  }
  const span = x1 - x0;
  const xStep = (span > 100 ? 20 : span > 50 ? 10 : 5) * (narrow && span > 30 ? 2 : 1);
  for (let v = Math.ceil(x0 / xStep) * xStep; v <= x1; v += xStep)
    svg.appendChild(el("text", { x: X(v), y: H - m.b + 20, "text-anchor": "middle", class: "tick" }, `${v}`));
  put(svg, "g-rule", R.line(m.l, H - m.b, W - m.r, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 2 }));
  put(svg, "g-rule", R.line(m.l, m.t, m.l, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 4 }));
  svg.appendChild(el("text", { x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle", class: "axis" }, opts.xLabel ?? ""));

  // Markers along the top (BMI at the patient's height on the weight axis).
  (opts.marks ?? []).forEach((mk, i) => {
    svg.appendChild(el("line", { x1: X(mk.x), x2: X(mk.x), y1: m.t - 4, y2: H - m.b, class: "mark" }));
    svg.appendChild(el("text", { x: X(mk.x), y: m.t - 9, "text-anchor": "middle", class: "marklbl" }, narrow && i ? mk.label.replace(/^BMI /, "") : mk.label));
  });

  // Patient's x: faint vertical guide.
  svg.appendChild(el("line", { x1: X(patient.x), x2: X(patient.x), y1: m.t, y2: H - m.b, class: "guide" }));

  // Lines. Equations are sketched; ratio and absolute lines are plain dashed paths
  // (rough.js restarts its dashes on every segment, which breaks the pattern).
  const ends = [];
  for (const s of series) {
    const seed = 101 + s.refIndex * 31 + s.key.length * 7;
    for (const key of keys) {
      const faint = lines === "both" && key === "pred";
      for (const run of runs(s.pts, key)) {
        if (run.pts.length < 2) continue;
        const cls = `g-c${s.refIndex} ls-${s.style}` + (run.extrap ? " extrap" : "") + (faint ? " faint" : "");
        const pts = run.pts.map((p) => [X(p.x), Y(p[key])]);
        let g;
        if (s.style === "eq") {
          g = put(svg, cls, R.linearPath(pts, { stroke: "currentColor", strokeWidth: faint ? 1 : 2, roughness: 0.5, bowing: 0.5, seed }));
        } else {
          g = el("g", { class: cls });
          g.appendChild(el("path", { d: "M" + pts.map((q) => q.map((v) => v.toFixed(1)).join(",")).join("L"), class: "ln" }));
          svg.appendChild(g);
        }
        g.appendChild(el("title", {}, `${s.label}: ${key === "pred" ? "predicted" : "upper limit of normal"}${run.extrap ? " (outside the study's range)" : ""}`));
      }
    }
    const last = [...s.pts].reverse().find((p) => p && p[main] != null);
    if (last) ends.push({ s, y: Y(last[main]), want: Y(last[main]) });
  }

  // End labels: swatch in the line's style and color, name in ink; nudged apart.
  if (labeled && ends.length) {
    const gap = narrow ? 14 : 16;
    ends.sort((a, b) => a.want - b.want);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + gap);
    const over = ends.at(-1).y - (H - m.b);
    if (over > 0) for (const e of ends) e.y -= over;
    for (let i = ends.length - 2; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - gap);
    const xe = W - m.r + 4;
    for (const e of ends) {
      const g = el("g", { class: `g-c${e.s.refIndex} ls-${e.s.style} endlab` });
      if (Math.abs(e.y - e.want) > 3) g.appendChild(el("path", { d: `M${xe - 4},${e.want.toFixed(1)}L${xe + 2},${e.y.toFixed(1)}`, class: "leader" }));
      g.appendChild(el("path", { d: `M${xe + 8},${e.y.toFixed(1)}h12`, class: "ln sw" }));
      g.appendChild(el("text", { x: xe + 24, y: e.y + 4, class: "endtxt" }, e.s.label));
      svg.appendChild(g);
    }
  }

  // Patient dot + label.
  put(svg, "g-dot", R.circle(X(patient.x), Y(patient.y), 13, { stroke: "currentColor", strokeWidth: 1.4, fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: 9 }));
  const right = X(patient.x) < W - m.r - 90;
  svg.appendChild(el("text", { x: X(patient.x) + (right ? 12 : -12), y: Y(patient.y) - 10, "text-anchor": right ? "start" : "end", class: "pt" }, patient.label));

  // Crosshair (moved by the page).
  const cross = el("line", { x1: 0, x2: 0, y1: m.t, y2: H - m.b, class: "cross", visibility: "hidden" });
  svg.appendChild(cross);
  return { X, Xinv, Y, plot: { l: m.l, r: W - m.r, t: m.t, b: H - m.b }, W, H, cross };
}

/**
 * Population chart (population.html): one dot per person, plain SVG (thousands of marks; no
 * sketching), with sketched axes to match the site. Optional reference lines, curves (the
 * patient's models swept across the axis) and a patient dot.
 *
 * pts:    [{ x, y, cls, shape: "c"|"s", dx, jx }]   dx = pixel nudge for repeated rows; jx = spread in x units (whole-year ages)
 * opts:   { xDomain, yDomain, xLabel, yLabel, fmtY, marks: [{ x, label }], hlines: [{ y, cls }],
 *           curves: [{ pts: [{ x, y }], cls, style }], patient: { x, y, label } | null, height }
 * @returns {{ X, Y, Xinv, Yinv, plot, W, H, pos: { px, py }[] }}
 */
export function drawPopChart(svg, pts, opts) {
  const W = Math.max(300, Math.round(svg.getBoundingClientRect().width) || 760);
  const narrow = W < 600;
  const H = opts.height ?? (narrow ? 380 : 460);
  const m = { l: narrow ? 40 : 58, r: 14, t: opts.marks?.length ? 28 : 12, b: 46 };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.replaceChildren();
  const R = rough.svg(svg);
  const fmtY = opts.fmtY ?? ((v) => `${v}`);
  const [x0, x1] = opts.xDomain, [y0, y1] = opts.yDomain;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const Xinv = (px) => x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0);

  const yStep = niceStep(y1 - y0, narrow ? 6 : 8);
  for (let v = Math.ceil(y0 / yStep) * yStep; v <= y1 + 1e-9; v += yStep) {
    svg.appendChild(el("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
    svg.appendChild(el("text", { x: m.l - 8, y: Y(v) + 5, "text-anchor": "end", class: "tick" }, fmtY(Math.round(v * 10) / 10)));
  }
  const xStep = niceStep(x1 - x0, narrow ? 5 : 9);
  for (let v = Math.ceil(x0 / xStep) * xStep; v <= x1 + 1e-9; v += xStep)
    svg.appendChild(el("text", { x: X(v), y: H - m.b + 20, "text-anchor": "middle", class: "tick" }, `${Math.round(v * 10) / 10}`));
  for (const mk of opts.marks ?? []) {
    if (mk.x < x0 || mk.x > x1) continue;
    svg.appendChild(el("line", { x1: X(mk.x), x2: X(mk.x), y1: m.t - 4, y2: H - m.b, class: "mark" }));
    svg.appendChild(el("text", { x: X(mk.x), y: m.t - 9, "text-anchor": "middle", class: "marklbl" }, mk.label));
  }
  for (const h of opts.hlines ?? []) {
    if (h.y < y0 || h.y > y1) continue;
    svg.appendChild(el("line", { x1: m.l, x2: W - m.r, y1: Y(h.y), y2: Y(h.y), class: h.cls }));
  }
  put(svg, "g-rule", R.line(m.l, H - m.b, W - m.r, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 2 }));
  put(svg, "g-rule", R.line(m.l, m.t, m.l, H - m.b, { stroke: "currentColor", strokeWidth: 1, roughness: 0.6, seed: 4 }));
  svg.appendChild(el("text", { x: (m.l + W - m.r) / 2, y: H - 6, "text-anchor": "middle", class: "axis" }, opts.xLabel ?? ""));
  if (opts.yLabel) svg.appendChild(el("text", { x: 12, y: (m.t + H - m.b) / 2, "text-anchor": "middle", class: "axis", transform: `rotate(-90 12 ${(m.t + H - m.b) / 2})` }, opts.yLabel));

  // Dots: one <path> per class+shape group keeps thousands of marks light.
  const groups = new Map();
  const pos = [];
  const r = narrow ? 2.1 : 2.5;
  for (const p of pts) {
    const px = X(p.x + (p.jx ?? 0)) + (p.dx ?? 0), py = Y(p.y);
    pos.push({ px, py });
    if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
    const k = `${p.cls}|${p.shape}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p.shape === "s"
      ? `M${(px - r).toFixed(1)},${(py - r).toFixed(1)}h${2 * r}v${2 * r}h${-2 * r}z`
      : `M${(px - r).toFixed(1)},${py.toFixed(1)}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`);
  }
  for (const [k, ds] of groups) {
    const [cls, shape] = k.split("|");
    const g = el("g", { class: `dots ${cls} sh-${shape}` });
    g.appendChild(el("path", { d: ds.join("") }));
    svg.appendChild(g);
  }

  // Curves over the cloud (the patient's models), with a surface halo so they read on dots.
  for (const c of opts.curves ?? []) {
    const ok = c.pts.filter((q) => q && q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1);
    if (ok.length < 2) continue;
    const d = "M" + ok.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join("L");
    const g = el("g", { class: `${c.cls} ls-${c.style} popcurve` });
    g.appendChild(el("path", { d, class: "halo" }));
    g.appendChild(el("path", { d, class: "ln" }));
    svg.appendChild(g);
  }
  if (opts.patient && opts.patient.x >= x0 && opts.patient.x <= x1) {
    const P = opts.patient;
    svg.appendChild(el("line", { x1: X(P.x), x2: X(P.x), y1: m.t, y2: H - m.b, class: "guide" }));
    if (P.y != null && P.y >= y0 && P.y <= y1) {
      put(svg, "g-dot", R.circle(X(P.x), Y(P.y), 13, { stroke: "currentColor", strokeWidth: 1.4, fill: "currentColor", fillStyle: "solid", roughness: 1.1, seed: 9 }));
      const right = X(P.x) < W - m.r - 90;
      svg.appendChild(el("text", { x: X(P.x) + (right ? 12 : -12), y: Y(P.y) - 10, "text-anchor": right ? "start" : "end", class: "pt" }, P.label));
    }
  }
  const cross = el("circle", { r: 6, class: "popsel", visibility: "hidden" });
  svg.appendChild(cross);
  return { X, Y, Xinv, plot: { l: m.l, r: W - m.r, t: m.t, b: H - m.b }, W, H, pos, cross };
}

function niceStep(span, target) {
  const raw = span / target, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag;
}
