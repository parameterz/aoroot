// Explore page: "the story behind the numbers". One site, one full-width chart of every
// model's upper limit (or predicted value) across height, age or weight, with the rest of
// the patient held: a lens on the patient, not a change to them. Every setting lives in the hash, so a link (or a poster QR code) opens
// an exact chart: site, curve, cl, look, cr (see lib/state.js).

import registry from "../registry/index.js";
import { covariates } from "../lib/covariates.js";
import { SITES } from "../lib/conventions.js";
import { decodeHash, encodeHash, convFromCode, LOOKS } from "../lib/state.js";
import { SITE_NAMES, fmtLen, fmtObserved } from "../lib/describe.js";
import { drawExploreChart } from "./cards.js";
import { modelSeries, inLook, crPicks, crFor, sweepRange, bmiMarks, AXIS_VAR, AXIS_LABEL, refShort, methodText } from "./curve.js";
import { POPULATION_SOURCE } from "../lib/population.js";
import { VERSION } from "../lib/version.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const SITE_SHORT = { annulus: "Annulus", sov: "Sinuses", stj: "STJ", aao: "Asc. aorta" };
const LOOK_TEXT = { ase: "ASE 2015", ht: "height only", age: "uses age", eq: "equations", ratio: "ratios", all: "everything" };
const LOOK_TITLE = {
  ase: "The guideline table: one range per sex, and the same ranges ÷ BSA",
  ht: "Models that use height and no weight (ratios and equations)",
  age: "Models with age in them (an age term, or age groups)",
  eq: "Fitted equations (solid lines)",
  ratio: "Simple ratios: diameter ÷ BSA or ÷ height (dashed lines)",
  all: "Every model that applies to this patient",
};
const LINES_TEXT = { uln: "upper limit", pred: "predicted", both: "both" };

let state, chart = null, series = [], shown = [];

function setView(mutate) {
  mutate(state.view);
  history.replaceState(null, "", encodeHash(state));
  render();
}

function render() {
  const decoded = decodeHash(location.hash);
  state = decoded.state;
  const { patient: p, view } = state;
  const units = view.units;
  document.getElementById("version").textContent = `v${VERSION}`;
  const errors = [...decoded.errors];

  const entered = SITES.filter((s) => state.y[s] != null);
  const ready = p.sex && p.age != null && p.height_cm != null && entered.length;
  const summary = document.getElementById("summary");
  if (!ready) {
    summary.innerHTML = `Nothing entered yet. <a href="index.html">Enter a patient</a> to explore the references.`;
    document.getElementById("explore").hidden = true;
    return;
  }
  document.getElementById("explore").hidden = false;
  const site = entered.includes(view.site) ? view.site : entered[0];
  const y = state.y[site];
  const cov = covariates(p);
  let axis = view.curve;
  if (axis === "wt" && p.weight_kg == null) { axis = "ht"; errors.push("vs weight needs a weight"); }

  // Summary bar, as on results: tapping it goes to Edit.
  const resultsHref = `results.html${esc(encodeHash({ ...state, view: { ...view, sel: null } }))}`;
  const editHref = `index.html${esc(encodeHash({ ...state, view: { ...view, sel: null } }))}`;
  summary.innerHTML =
    `<a class="sum-info" href="${editHref}" title="Edit the entered values"><b>${esc(SITE_SHORT[site])} ${esc(fmtObserved(y, units))}</b> · ` +
    `${p.sex === "male" ? "M" : "F"} · ${p.age} y · ${Math.round(p.height_cm * 10) / 10} cm` +
    `${p.weight_kg != null ? ` · ${Math.round(p.weight_kg * 10) / 10} kg` : " · no weight"}` +
    `<span class="sum-bsa">${cov.bmi ? ` · BSA ${cov.bsa_dubois.toFixed(2)} m² · BMI ${cov.bmi.toFixed(1)}` : ""}</span></a>` +
    `<a class="sum-edit" href="${editHref}">Edit</a><a class="sum-edit" href="${resultsHref}">Results</a>`;

  // Series for this site and axis; which are shown comes from cr (by hand) or the quick look.
  series = modelSeries(registry, state, site, axis).filter((s) => s.pts.some(Boolean));
  const known = new Set(registry.map((r) => r.id));
  for (const t of view.cr ?? []) if (!known.has(t.split(".")[0])) errors.push(`cr: no reference "${t.split(".")[0]}"`);
  shown = view.cr ? series.filter((s) => crPicks(view.cr, s)) : series.filter((s) => inLook(view.look, s));
  const shownKeys = new Set(shown.map((s) => s.key));

  document.getElementById("errors").innerHTML = errors.length
    ? `<p class="errors">Some settings in the link were ignored: ${esc(errors.join("; "))}.</p>` : "";

  // Controls.
  const seg = (name, opts, cur, dis = {}) => `<span class="seg small-seg" role="radiogroup">${opts.map(([v, t]) =>
    `<label${dis[v] ? ` title="${esc(dis[v])}"` : ""}><input type="radio" name="${name}" value="${v}" ${cur === v ? "checked" : ""}${dis[v] ? " disabled" : ""}> ${t}</label>`).join("")}</span>`;
  document.getElementById("controls").innerHTML =
    (entered.length > 1 ? `<div class="ctl"><span class="ctl-lbl">Site</span>${seg("site", entered.map((s) => [s, SITE_SHORT[s]]), site)}</div>` : "") +
    `<div class="ctl"><span class="ctl-lbl">Against</span>${seg("curve", [["ht", "height"], ["age", "age"], ["wt", "weight"]], axis,
      p.weight_kg == null ? { wt: "Enter a weight to sweep weight" } : {})}</div>` +
    `<div class="ctl"><span class="ctl-lbl">Lines</span>${seg("cl", Object.entries(LINES_TEXT), view.cl)}</div>` +
    `<div class="ctl"><button type="button" class="pf" id="roToggle" aria-pressed="${!!view.ro}"
      title="Show each line's value where you hover or drag on the chart">read values on the chart</button></div>` +
    `<div class="ctl looks"><span class="ctl-lbl">Quick look</span>${LOOKS.map((k) =>
      `<button type="button" class="pf" data-look="${k}" title="${esc(LOOK_TITLE[k])}" aria-pressed="${!view.cr && view.look === k}">${LOOK_TEXT[k]}</button>`).join("")}` +
    `${view.cr ? `<span class="small muted">picked by hand</span>` : ""}</div>`;

  // Heading and caption.
  const conv = convFromCode(state.conv[site]);
  document.getElementById("charthead").innerHTML =
    `<h2>${esc(SITE_NAMES[site])} <span class="nowrap">${esc(fmtObserved(y, units))}</span>
      <span class="muted small">(${esc(conv.edge)} edge, ${esc(conv.phase)})</span></h2>
    <p class="handnote">${esc(caption(axis, p))}</p>`;

  // Chart.
  const { min, max } = sweepRange(axis, p);
  const px = p[AXIS_VAR[axis]];
  const svg = document.getElementById("chart");
  svg.setAttribute("aria-label", `${LINES_TEXT[view.cl]} for ${shown.length} models against ${AXIS_LABEL[axis].replace(/ \(.*/, "").toLowerCase()}, with this patient; the values at any point are listed below the chart`);
  chart = drawExploreChart(svg, shown, { x: px, y, label: fmtObserved(y, units) }, {
    lines: view.cl, xLabel: AXIS_LABEL[axis] + (axis === "wt" ? ` · height ${Math.round(p.height_cm)} cm` : ""),
    fmtY: (v) => (units === "cm" ? (v / 10).toFixed(1) : `${v}`),
    marks: axis === "wt" ? bmiMarks(p.height_cm, [min, max]) : [],
  });
  hideTip();
  svgEl.classList.toggle("reading", !!view.ro);
  readout(axis, y, units);

  // Legend and model chips, grouped by reference.
  const byRef = [];
  for (const s of series) {
    let g = byRef.find((x) => x.ref === s.ref);
    if (!g) byRef.push((g = { ref: s.ref, items: [] }));
    g.items.push(s);
  }
  document.getElementById("chips").innerHTML = byRef.map(({ ref, items }) => {
    const on = items.filter((s) => shownKeys.has(s.key)).length;
    return `<div class="chiprow"><button type="button" class="refbtn" data-ref="${esc(ref.id)}" aria-pressed="${on === items.length}"
        title="${on === items.length ? "Hide" : "Show"} all of ${esc(ref.label)}">${esc(refShort(ref))}</button>` +
      items.map((s) => `<button type="button" class="key c${s.refIndex} ls-${s.style}" data-key="${esc(s.key)}" aria-pressed="${shownKeys.has(s.key)}"
        title="${esc(ref.label)}: ${esc(s.sub)}">${esc(methodText(s.method))}</button>`).join("") + `</div>`;
  }).join("") +
    `<p class="legend-note small muted">solid: equation · dashed: ratio · dotted: no body size (one range per sex) · faded: outside the study's range ·
      ${axis === "age" ? "height and weight" : axis === "ht" ? "age, sex and weight" : "height, age and sex"} held at this patient's values${axis === "wt" ? " · BMI marked along the top" : ""}.
      Axis limits: ${esc(POPULATION_SOURCE)}.</p>`;
  document.getElementById("poplink").href = `population.html${esc(encodeHash({ ...state, view: { ...view, sel: null, site, pop: p.sex, px: axis === "age" ? "wt" : axis } }))}`.replace(/&amp;/g, "&");
}

function caption(axis, p) {
  if (axis === "wt") return `Across weight, height held at ${Math.round(p.height_cm)} cm: ratios to BSA climb with every kilogram, fat included; equations climb more gently; height-only and absolute limits stay flat.`;
  if (axis === "age") return `Across age, height and weight held: only models with age in them move, and age groups step.`;
  return `Across height${p.weight_kg != null ? `, weight held at ${Math.round(p.weight_kg)} kg` : ""}: absolute limits stay flat while size-adjusted limits rise.${p.weight_kg != null ? " Weight is held, so BMI falls left to right." : ""}`;
}

/** The table: always the patient's numbers. It never moves with the chart. */
function readout(axis, y, units) {
  const box = document.getElementById("readout");
  const p = state.patient;
  if (!shown.length) { box.innerHTML = ""; return; }
  const x = p[AXIS_VAR[axis]];
  const at = valuesAt(x);
  const where = axis === "wt" ? `${Math.round(x)} kg (BMI ${(x / (p.height_cm / 100) ** 2).toFixed(1)})`
    : axis === "ht" ? `${Math.round(x * 10) / 10} cm` : `${x} years`;
  const ulns = at.map(({ pt }) => pt.uln).filter((v) => v != null);
  const above = ulns.filter((v) => y > v).length;
  const lead = ulns.length
    ? `Upper limits ${ulns.length > 1 ? `run from <b>${fmtLen(Math.min(...ulns), units)}</b> to <b>${fmtLen(Math.max(...ulns), units)}</b>` : `<b>${fmtLen(ulns[0], units)}</b>`}:
       ${fmtObserved(y, units)} is above ${above === ulns.length && ulns.length > 1 ? "all" : above} of ${ulns.length}.`
    : "";
  box.innerHTML = `<div class="ro-head"><b>This patient, ${esc(where)}</b></div>
    <p class="ro-lead">${lead}</p>
    <div class="tablewrap"><table class="ro"><thead><tr><th>Model</th><th class="num">Predicted</th><th class="num">Upper limit</th><th class="ro-flag"></th></tr></thead><tbody>` +
    at.map(({ s, pt }) => `<tr class="${pt.extrap ? "extrap" : ""}"><td><i class="swl g-c${s.refIndex} ls-${s.style}" aria-hidden="true"></i> ${esc(s.label)}${pt.extrap ? ` <span class="flag">outside study</span>` : ""}</td>
      <td class="num">${num(pt.pred, units)}</td><td class="num">${num(pt.uln, units)}</td>
      <td>${pt.uln != null && y > pt.uln ? `<span class="flag">${fmtObserved(y, units)} above</span>` : ""}</td></tr>`).join("") +
    `</tbody></table></div><p class="small muted">${units}; ${state.view.cl === "pred" ? "sorted by predicted" : "sorted by upper limit"}.</p>`;
}

/** Each shown model's point at x (nearest sweep step), sorted by the line drawn. */
function valuesAt(x) {
  const main = state.view.cl === "pred" ? "pred" : "uln";
  return shown.map((s) => {
    const pts = s.pts.filter(Boolean);
    if (!pts.length) return null;
    const pt = pts.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
    return Math.abs(pt.x - x) <= 1 ? { s, pt } : null;
  }).filter(Boolean).sort((a, b) => (b.pt[main] ?? 0) - (a.pt[main] ?? 0));
}

const num = (mm, units) => fmtLen(mm, units).replace(/ (mm|cm)$/, "");

// ── Read values on the chart (ro=1): crosshair, dots and a small box while hovering or
// dragging; gone on release, so a stray tap leaves nothing behind. Off by default, so a
// teaching link opens with nothing over the lines.
const svgEl = document.getElementById("chart");
const tip = document.getElementById("charttip");
function hideTip() {
  tip.hidden = true;
  if (!chart) return;
  chart.cross.setAttribute("visibility", "hidden");
  svgEl.querySelector("g.tipdots")?.remove();
}
function showTip(e) {
  if (!chart || !state.view.ro || !shown.length) return;
  const r = svgEl.getBoundingClientRect();
  const k = chart.W / r.width;
  const px = (e.clientX - r.left) * k;
  if (px < chart.plot.l || px > chart.plot.r) { hideTip(); return; }
  const p = state.patient;
  const axis = state.view.curve === "wt" && p.weight_kg == null ? "ht" : state.view.curve;
  const step = axis === "age" ? 0.5 : 1;
  const x = Math.round(chart.Xinv(px) / step) * step;
  const at = valuesAt(x);
  const keys = state.view.cl === "both" ? ["pred", "uln"] : [state.view.cl];
  const units = state.view.units;
  // Crosshair and a dot where each line crosses it.
  const cx = chart.X(x);
  chart.cross.setAttribute("x1", cx); chart.cross.setAttribute("x2", cx);
  chart.cross.setAttribute("visibility", "visible");
  svgEl.querySelector("g.tipdots")?.remove();
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  g.setAttribute("class", "tipdots");
  for (const { s, pt } of at) for (const key of keys) {
    if (pt[key] == null) continue;
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    c.setAttribute("cx", cx); c.setAttribute("cy", chart.Y(pt[key])); c.setAttribute("r", key === "pred" && keys.length > 1 ? 2.5 : 4);
    c.setAttribute("class", `g-c${s.refIndex}`);
    g.appendChild(c);
  }
  svgEl.appendChild(g);
  // The box: on the side of the crosshair with more room, at the top of the plot.
  const where = axis === "wt" ? `${Math.round(x)} kg · BMI ${(x / (p.height_cm / 100) ** 2).toFixed(1)}`
    : axis === "ht" ? `${Math.round(x)} cm` : `${x} y`;
  const main = state.view.cl === "pred" ? "pred" : "uln";
  tip.innerHTML = `<div class="tip-head">${esc(where)}</div>` + at.map(({ s, pt }) =>
    `<div class="tip-row${pt.extrap ? " extrap" : ""}"><i class="swl g-c${s.refIndex} ls-${s.style}"></i><span>${esc(s.label)}</span><b>${num(pt[main], units)}</b></div>`).join("") +
    `<div class="tip-foot">${main === "uln" ? "upper limit" : "predicted"}, ${units}</div>`;
  tip.hidden = false;
  const wrap = tip.parentElement.getBoundingClientRect();
  const cxPx = r.left - wrap.left + cx / k;
  const right = cx < (chart.plot.l + chart.plot.r) / 2;
  tip.style.top = `${r.top - wrap.top + chart.plot.t / k + 4}px`;
  tip.style.left = right ? `${cxPx + 12}px` : "";
  tip.style.right = right ? "" : `${wrap.width - cxPx + 12}px`;
}
svgEl.addEventListener("pointerdown", (e) => { if (state.view.ro) { showTip(e); svgEl.setPointerCapture?.(e.pointerId); } });
svgEl.addEventListener("pointermove", (e) => { if (state.view.ro && (e.pointerType === "mouse" || e.buttons)) showTip(e); });
for (const ev of ["pointerup", "pointercancel"]) svgEl.addEventListener(ev, (e) => { if (e.pointerType !== "mouse") hideTip(); });
svgEl.addEventListener("pointerleave", hideTip);

// Wiring (delegated; the controls are rebuilt on every render).
document.getElementById("controls").addEventListener("change", (e) => {
  const t = e.target;
  if (t.name === "site") setView((v) => { v.site = t.value; });
  if (t.name === "curve") setView((v) => { v.curve = t.value; });
  if (t.name === "cl") setView((v) => { v.cl = t.value; });
});
document.getElementById("controls").addEventListener("click", (e) => {
  if (e.target.closest("#roToggle")) { setView((v) => { v.ro = !v.ro; }); return; }
  const b = e.target.closest("button[data-look]");
  if (b) setView((v) => { v.look = b.dataset.look; v.cr = null; });
});
document.getElementById("chips").addEventListener("click", (e) => {
  const keyBtn = e.target.closest("button[data-key]"), refBtn = e.target.closest("button[data-ref]");
  if (!keyBtn && !refBtn) return;
  const on = new Set(shown.map((s) => s.key));
  if (keyBtn) { const k = keyBtn.dataset.key; on.has(k) ? on.delete(k) : on.add(k); }
  else {
    const mine = series.filter((s) => s.ref.id === refBtn.dataset.ref).map((s) => s.key);
    const all = mine.every((k) => on.has(k));
    for (const k of mine) all ? on.delete(k) : on.add(k);
  }
  setView((v) => { v.cr = crFor(series, on); });
});
document.getElementById("copylink").addEventListener("click", async () => {
  const msg = document.getElementById("copied");
  try { await navigator.clipboard.writeText(location.href); msg.textContent = "Link copied."; }
  catch { msg.textContent = "Copy the address bar to share this view."; }
  setTimeout(() => (msg.textContent = ""), 2500);
});

window.addEventListener("hashchange", render);
let lastW = window.innerWidth, resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (Math.abs(window.innerWidth - lastW) > 40) { lastW = window.innerWidth; render(); } }, 150);
});
render();
