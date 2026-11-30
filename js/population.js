// Population page: "the same references, a population perspective". About 3,000 US adults
// (NHANES 2021–2023, self-weighting sample), each scored with the site's own engine; pick
// two models and see where they agree and for whom they don't. Color means the role
// (A orange, B blue), not the reference: any pair, even two models of one reference, contrasts. Settings live in the hash
// (site, pop, px, pv, ma, mb, thr, ro; see lib/state.js), so a link opens an exact view.

import registry from "../registry/index.js";
import { SITES } from "../lib/conventions.js";
import { decodeHash, encodeHash, convFromCode } from "../lib/state.js";
import { SITE_NAMES, fmtObserved } from "../lib/describe.js";
import { covariates } from "../lib/covariates.js";
import { drawPopChart } from "./cards.js";
import { modelSeries, styleOf } from "./curve.js";
import { bodies, scorePopulation, summarize, collapse, X_OF, X_LABEL, quantile, DEFAULT_A, DEFAULT_B } from "./popmodel.js";
import { VERSION } from "../lib/version.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const SITE_SHORT = { annulus: "Annulus", sov: "Sinuses", stj: "STJ", aao: "Asc. aorta" };
const fmt1 = (v) => (v == null ? "–" : v.toFixed(1));
const pct = (v) => (v == null ? "–" : `${Math.round(v)}%`);

let sample = null, state, chart = null, cache = { key: null, scored: null }, view = null;

function setView(mutate) {
  mutate(state.view);
  history.replaceState(null, "", encodeHash(state));
  render();
}

async function load() {
  try {
    const res = await fetch("data/nhanes_sample.json");
    sample = await res.json();
  } catch {
    document.getElementById("summary").textContent = "The population data could not be loaded.";
    return;
  }
  render();
}

function render() {
  const decoded = decodeHash(location.hash);
  state = decoded.state;
  const { patient: p, view: v } = state;
  document.getElementById("version").textContent = `v${VERSION}`;
  const errors = [...decoded.errors];
  const units = v.units;

  const sex = v.pop ?? (p.sex === "male" ? "male" : "female");
  const site = SITES.includes(v.site) ? v.site : "sov";
  const axis = v.px;

  // Score (cached: switching models, view, axis or threshold is free).
  const key = [site, sex, state.conv[site], JSON.stringify(v.picks), JSON.stringify(v.sd)].join("|");
  if (cache.key !== key) cache = { key, scored: scorePopulation(registry, state, site, bodies(sample, sex)) };
  const { models, rows } = cache.scored;
  const byKey = new Map(models.map((m) => [m.key, m]));
  const pick = (want, fallback, avoid) => (byKey.has(want) ? want : byKey.has(fallback) && fallback !== avoid ? fallback : models.find((m) => m.key !== avoid)?.key);
  if (v.ma && !byKey.has(v.ma)) errors.push(`ma: ${v.ma} doesn't apply at this site`);
  if (v.mb && !byKey.has(v.mb)) errors.push(`mb: ${v.mb} doesn't apply at this site`);
  const A = pick(v.ma, DEFAULT_A), B = pick(v.mb, DEFAULT_B, A);
  const mA = byKey.get(A), mB = byKey.get(B);
  document.getElementById("errors").innerHTML = errors.length ? `<p class="errors">Some settings in the link were ignored: ${esc(errors.join("; "))}.</p>` : "";

  // Summary bar: the patient, when there is one.
  const sum = document.getElementById("summary");
  const hasPt = p.sex && p.age != null && p.height_cm != null;
  const ptHash = (extra = {}) => esc(encodeHash({ ...state, view: { ...v, sel: null, ...extra } }));
  if (hasPt) {
    const cov = covariates(p);
    const y = state.y[site];
    sum.innerHTML = `<span class="sum-info"><b>Patient</b> · ${y != null ? `${esc(SITE_SHORT[site])} ${esc(fmtObserved(y, units))} · ` : ""}${p.sex === "male" ? "M" : "F"} · ${p.age} y · ${Math.round(p.height_cm)} cm${p.weight_kg != null ? ` · ${Math.round(p.weight_kg)} kg` : ""}${cov.bmi ? ` · BMI ${cov.bmi.toFixed(1)}` : ""}</span>` +
      `<a class="sum-edit" href="explore.html${ptHash({ site })}">Explore</a><a class="sum-edit" href="results.html${ptHash()}">Results</a>`;
  } else {
    sum.innerHTML = `<span class="sum-info">No patient: just the population. <a href="index.html">Enter a patient</a> to see where they sit.</span>`;
  }

  // Controls.
  const seg = (name, opts, cur) => `<span class="seg small-seg" role="radiogroup">${opts.map(([val, t]) =>
    `<label><input type="radio" name="${name}" value="${val}" ${cur === val ? "checked" : ""}> ${t}</label>`).join("")}</span>`;
  const optgroups = (cur, avoid) => {
    const refs = [...new Set(models.map((m) => m.ref))];
    return refs.map((r) => `<optgroup label="${esc(r.label)}">` + models.filter((m) => m.ref === r).map((m) =>
      `<option value="${esc(m.key)}" ${m.key === cur ? "selected" : ""}${m.key === avoid ? " disabled" : ""}>${esc(m.label)}</option>`).join("") + `</optgroup>`).join("");
  };
  document.getElementById("controls").innerHTML =
    `<div class="ctl"><span class="ctl-lbl">Site</span>${seg("site", SITES.map((s) => [s, SITE_SHORT[s]]), site)}</div>` +
    `<div class="ctl"><span class="ctl-lbl">Adults</span>${seg("pop", [["female", "women"], ["male", "men"]], sex)}</div>` +
    `<div class="ctl"><span class="ctl-lbl">Against</span>${seg("px", [["wt", "weight"], ["bmi", "BMI"], ["ht", "height"], ["age", "age"]], axis)}</div>` +
    `<div class="ctl"><span class="ctl-lbl">Show</span>${seg("pv", [["lim", "both limits"], ["diff", "A − B"]], v.pv)}</div>` +
    `<div class="ctl models"><label class="msel"><span class="ctl-lbl"><span class="shape c role-a" aria-hidden="true"></span> Model A</span>
        <select name="ma">${optgroups(A, B)}</select></label>
      <label class="msel"><span class="ctl-lbl"><span class="shape s role-b" aria-hidden="true"></span> Model B</span>
        <select name="mb">${optgroups(B, A)}</select></label>
      <button type="button" class="pf" id="swap" title="Swap A and B">swap</button></div>` +
    `<div class="ctl"><label><span class="ctl-lbl">Threshold</span> <select name="thr">${[1, 2, 3, 4, 5].map((t) => `<option value="${t}" ${v.thr === t ? "selected" : ""}>${t} mm</option>`).join("")}</select></label>
      <button type="button" class="pf" id="roToggle" aria-pressed="${!!v.ro}" title="Show one person's values where you hover or drag on the chart">read values on the chart</button></div>`;

  // Chart data.
  const xOf = X_OF[axis];
  const xs = rows.map((r) => xOf(r.body));
  const xDomain = axis === "age" ? [17, 81] : [Math.floor(quantile(xs, 0.005)), Math.ceil(quantile(xs, 0.995))];
  const both = rows.filter((r) => r.vals[A] && r.vals[B]);
  const seenRow = new Map();
  // Whole-year ages would stack in stripes: spread each person by a fixed fraction of a year (same every time).
  const jit = (r) => (axis === "age" ? (((r.body.i * 0.61803) % 1) - 0.5) * 0.8 : 0);
  const nudge = (r) => { const k = `${r.body.age}|${r.body.height_cm}|${r.body.weight_kg}`; const n = seenRow.get(k) ?? 0; seenRow.set(k, n + 1); return n * 3; };
  let pts, yDomain, yLabel, hlines = [], curves = [], ptY = null, ptLabel = "";
  const thr = v.thr;
  if (v.pv === "diff") {
    pts = both.map((r) => { const d = r.vals[A].uln - r.vals[B].uln;
      return { x: xOf(r.body), jx: jit(r), y: d, row: r, dx: nudge(r), shape: "c",
        cls: d >= thr ? `role-a hi` : d <= -thr ? `role-b hi` : "neutral" }; });
    const ds = pts.map((q) => q.y);
    const lo = Math.min(quantile(ds, 0.005), -thr - 1), hi = Math.max(quantile(ds, 0.995), thr + 1);
    yDomain = [Math.floor(lo), Math.ceil(hi)];
    yLabel = "A − B, upper limits (mm)";
    hlines = [{ y: 0, cls: "zero" }, { y: thr, cls: "thr" }, { y: -thr, cls: "thr" }];
  } else {
    seenRow.clear();
    const ptsA = both.map((r) => ({ x: xOf(r.body), jx: jit(r), y: r.vals[A].uln, row: r, dx: nudge(r), shape: "c", cls: `role-a ma` }));
    seenRow.clear();
    const ptsB = both.map((r) => ({ x: xOf(r.body), jx: jit(r), y: r.vals[B].uln, row: r, dx: nudge(r), shape: "s", cls: `role-b mb` }));
    pts = [...ptsA, ...ptsB];
    const ys = pts.map((q) => q.y);
    yDomain = [Math.floor(quantile(ys, 0.005)) - 1, Math.ceil(quantile(ys, 0.995)) + 1];
    yLabel = "Upper limit of normal (mm)";
  }

  // Patient overlay: their two models (or A − B) swept across this axis, and their dot.
  if (hasPt && p.sex === sex && (axis === "ht" || p.weight_kg != null)) {
    const sweepAxis = axis === "ht" ? "ht" : axis === "age" ? "age" : "wt";
    const h2 = (p.height_cm / 100) ** 2;
    const range = axis === "bmi" ? { min: Math.floor(xDomain[0] * h2), max: Math.ceil(xDomain[1] * h2), step: 1 }
      : axis === "age" ? { min: 18, max: 80, step: 0.5 } : { min: xDomain[0], max: xDomain[1], step: axis === "ht" ? 0.5 : 1 };
    const ser = modelSeries(registry, state, site, sweepAxis, { range });
    const sA = ser.find((s) => s.key === A), sB = ser.find((s) => s.key === B);
    const toX = (x) => (axis === "bmi" ? x / h2 : x);
    const px = axis === "bmi" ? covariates(p).bmi : axis === "ht" ? p.height_cm : axis === "age" ? Math.min(p.age, 80) : p.weight_kg;
    if (v.pv === "diff" && sA && sB) {
      curves.push({ pts: sA.pts.map((q, i) => q && sB.pts[i] ? { x: toX(q.x), y: q.uln - sB.pts[i].uln } : null), cls: "ink", style: "eq" });
      const at = (s) => s.pts.filter(Boolean).reduce((a, b) => (Math.abs(toX(b.x) - px) < Math.abs(toX(a.x) - px) ? b : a));
      ptY = at(sA).uln - at(sB).uln; ptLabel = `patient ${ptY >= 0 ? "+" : ""}${ptY.toFixed(1)}`;
    } else if (v.pv !== "diff") {
      for (const [s, m, role] of [[sA, mA, "role-a"], [sB, mB, "role-b"]]) if (s) curves.push({ pts: s.pts.map((q) => q && { x: toX(q.x), y: q.uln }), cls: role, style: styleOf(m.method) });
      const yv = state.y[site];
      if (yv != null) { ptY = yv; ptLabel = fmtObserved(yv, units); }
    }
    view = { patientX: px };
  } else view = { patientX: null };

  const svg = document.getElementById("chart");
  const sm = summarize(rows, A, B, thr);
  svg.setAttribute("aria-label", `${sex === "male" ? "Men" : "Women"}: ${v.pv === "diff" ? `${mA.label} minus ${mB.label}` : `upper limits by ${mA.label} and ${mB.label}`} against ${X_LABEL[axis].replace(/ \(.*/, "").toLowerCase()}, one dot per person; the numbers are in the table below`);
  chart = drawPopChart(svg, pts, {
    xDomain, yDomain, xLabel: X_LABEL[axis], yLabel,
    fmtY: (val) => (units === "cm" && v.pv !== "diff" ? (val / 10).toFixed(1) : `${val}`),
    marks: axis === "bmi" ? [25, 30, 35, 40].map((b) => ({ x: b, label: `${b}` })) : [],
    hlines, curves, patient: view.patientX != null ? { x: view.patientX, y: ptY, label: ptLabel } : null,
  });
  chart.pts = pts;
  hideTip();
  svg.classList.toggle("reading", !!v.ro);

  // Heading, legend, summary and table.
  const offAxis = pts.filter((q) => q.x < xDomain[0] || q.x > xDomain[1] || q.y < yDomain[0] || q.y > yDomain[1]).length;
  const who = sex === "male" ? "men" : "women";
  document.getElementById("charthead").innerHTML =
    `<h2>${esc(SITE_NAMES[site])} <span class="muted small">(${esc(convFromCode(state.conv[site]).edge)} edge, ${esc(convFromCode(state.conv[site]).phase)})</span></h2>
     <p class="handnote">${v.pv === "diff"
       ? `Each dot is one US adult: model A's upper limit minus model B's. Colored past ±${thr} mm, where the two disagree by at least that much.`
       : `Each dot is one US adult, twice: circles are model A's upper limit for them, squares are model B's.`}</p>`;
  const legend = v.pv === "diff"
    ? `<span><i class="shape c role-a"></i> A ≥ ${thr} mm above B</span><span><i class="shape c role-b"></i> B ≥ ${thr} mm above A</span><span><i class="shape c neutral"></i> within ${thr} mm</span>`
    : `<span><i class="shape c role-a"></i> A: ${esc(mA.label)}</span><span><i class="shape s role-b"></i> B: ${esc(mB.label)}</span>`;
  // Hints when a cloud collapses onto lines (its limit depends only on what's on the x-axis).
  const axisWord = X_LABEL[axis].replace(/ \(.*/, "").toLowerCase();
  const hidden = curves.length ? " (under the patient's line)" : "";
  const hintFor = (name, c) => !c ? "" :
    c.kind === "flat" ? `${name} gives every ${sex === "male" ? "man" : "woman"} the same limit, ${fmt1(c.value)} mm, so its dots all sit on one flat line${hidden}.` :
    c.kind === "steps" ? `${name} gives only ${c.n} different limits (one per age group), so its dots sit on ${c.n} flat lines.` :
    c.kind === "curves" ? `${name} depends only on ${axisWord} within each age group here, so ${name === "A − B" ? "the dots fall" : "its dots fall"} on ${c.n} separate lines, one per age group.` :
    `${name} depends only on ${axisWord} here, so ${name === "A − B" ? "every dot falls" : "its dots fall"} on a single line${hidden}.`;
  const hints = v.pv === "diff"
    ? [hintFor("A − B", collapse(pts))].filter(Boolean)
    : [hintFor(`A (${mA.label})`, collapse(pts.filter((q) => q.shape === "c"))), hintFor(`B (${mB.label})`, collapse(pts.filter((q) => q.shape === "s")))].filter(Boolean);
  document.getElementById("pophint").innerHTML = hints.map((h) => `<p>${esc(h)}</p>`).join("");
  document.getElementById("legend").innerHTML = legend +
    (curves.length ? `<span class="small muted">lines: this patient${v.pv === "diff" ? "'s A − B" : "'s two models"} across ${X_LABEL[axis].replace(/ \(.*/, "").toLowerCase()}</span>` : "") +
    (offAxis ? `<span class="small muted">${offAxis} dot${offAxis > 1 ? "s" : ""} beyond the axes not drawn (still counted)</span>` : "") +
    (axis === "age" ? `<span class="small muted">NHANES records everyone 80 or older as 80, so that column stacks them</span>` : "");

  const a = sm.all;
  document.getElementById("popsum").innerHTML = a.n
    ? `<p class="ro-lead">Among US adult ${who} (${a.n.toLocaleString()} in the sample where both models apply), <b>${esc(mA.label)}</b> and <b>${esc(mB.label)}</b> agree within ${thr} mm for <b>${pct(a.agree)}</b>. A sets the upper limit at least ${thr} mm higher for <b>${pct(a.aHigher)}</b>, and B does for <b>${pct(a.bHigher)}</b>.
        Median upper limits: ${fmt1(a.medA)} vs ${fmt1(a.medB)} mm.</p>
       <div class="tablewrap"><table class="ro popt"><thead><tr><th>BMI</th><th class="num">Share</th><th class="num">Med. A</th><th class="num">Med. B</th><th class="num">Agree ±${thr}</th><th class="num">A higher</th><th class="num">B higher</th></tr></thead><tbody>` +
      sm.byBmi.map((c) => `<tr><td>${c.label}</td><td class="num">${pct(c.share)}</td><td class="num">${fmt1(c.medA)}</td><td class="num">${fmt1(c.medB)}</td><td class="num">${c.n >= 20 ? pct(c.agree) : "–"}</td><td class="num">${c.n >= 20 ? pct(c.aHigher) : "–"}</td><td class="num">${c.n >= 20 ? pct(c.bHigher) : "–"}</td></tr>`).join("") +
      `</tbody></table></div><p class="small muted">Share: of US adult ${who}. Medians in mm. Agree: % of the row whose two upper limits are within ${thr} mm of each other. A higher / B higher: % whose limit by that model is at least ${thr} mm above the other's. All among people where both models apply; rows with fewer than 20 people show –. Each sampled person stands for the same share of US adults, so these are population estimates, without confidence intervals.</p>`
    : `<p>These two models never apply to the same people here. Pick another pair.</p>`;
}

// ── Read values on the chart (ro=1): nearest person under the pointer, gone on release ──
const svgEl = document.getElementById("chart");
const tip = document.getElementById("charttip");
function hideTip() { tip.hidden = true; chart?.cross?.setAttribute("visibility", "hidden"); }
function showTip(e) {
  if (!chart || !state.view.ro) return;
  const r = svgEl.getBoundingClientRect(), k = chart.W / r.width;
  const mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
  let best = -1, bd = 14 * 14;
  chart.pos.forEach((q, i) => { const d = (q.px - mx) ** 2 + (q.py - my) ** 2; if (d < bd) { bd = d; best = i; } });
  if (best < 0) { hideTip(); return; }
  const pt = chart.pts[best], b = pt.row.body, { px, py } = chart.pos[best];
  chart.cross.setAttribute("cx", px); chart.cross.setAttribute("cy", py); chart.cross.setAttribute("visibility", "visible");
  const A = Object.keys(pt.row.vals);
  const v = state.view;
  const models = cache.scored.models;
  const ka = v.ma && pt.row.vals[v.ma] ? v.ma : (pt.row.vals[DEFAULT_A] ? DEFAULT_A : A[0]);
  const kb = v.mb && pt.row.vals[v.mb] ? v.mb : (pt.row.vals[DEFAULT_B] ? DEFAULT_B : A[1]);
  const lab = (key) => models.find((m) => m.key === key)?.label ?? key;
  const ua = pt.row.vals[ka]?.uln, ub = pt.row.vals[kb]?.uln;
  tip.innerHTML = `<div class="tip-head">${b.age === 80 ? "80+" : b.age} y · ${b.height_cm} cm · ${b.weight_kg} kg · BMI ${b.bmi.toFixed(1)}</div>` +
    `<div class="tip-row"><i class="shape c role-a" aria-hidden="true"></i><span>A · ${esc(lab(ka))}</span><b>${fmt1(ua)}</b></div>` +
    `<div class="tip-row"><i class="shape s role-b" aria-hidden="true"></i><span>B · ${esc(lab(kb))}</span><b>${fmt1(ub)}</b></div>` +
    (ua != null && ub != null ? `<div class="tip-foot">A − B ${(ua - ub >= 0 ? "+" : "")}${(ua - ub).toFixed(1)} mm${(() => { const xa = pt.row.vals[ka]?.extrap, xb = pt.row.vals[kb]?.extrap; return xa && xb ? " · outside both studies' ranges" : xa ? " · outside A's study range" : xb ? " · outside B's study range" : ""; })()}</div>` : "");
  tip.hidden = false;
  const wrap = tip.parentElement.getBoundingClientRect();
  const left = r.left - wrap.left + px / k, top = r.top - wrap.top + py / k;
  const right = px < chart.W / 2;
  tip.style.left = right ? `${left + 12}px` : "";
  tip.style.right = right ? "" : `${wrap.width - left + 12}px`;
  tip.style.top = `${Math.max(0, top - 70)}px`;
}
svgEl.addEventListener("pointerdown", (e) => { if (state.view.ro) { showTip(e); svgEl.setPointerCapture?.(e.pointerId); } });
svgEl.addEventListener("pointermove", (e) => { if (state.view.ro && (e.pointerType === "mouse" || e.buttons)) showTip(e); });
for (const ev of ["pointerup", "pointercancel"]) svgEl.addEventListener(ev, (e) => { if (e.pointerType !== "mouse") hideTip(); });
svgEl.addEventListener("pointerleave", hideTip);

// Wiring.
const ctl = document.getElementById("controls");
ctl.addEventListener("change", (e) => {
  const t = e.target;
  if (t.name === "site") setView((v) => { v.site = t.value; });
  if (t.name === "pop") setView((v) => { v.pop = t.value; });
  if (t.name === "px") setView((v) => { v.px = t.value; });
  if (t.name === "pv") setView((v) => { v.pv = t.value; });
  if (t.name === "ma" || t.name === "mb") setView((v) => { v[t.name] = t.value; });
  if (t.name === "thr") setView((v) => { v.thr = Number(t.value); });
});
ctl.addEventListener("click", (e) => {
  if (e.target.closest("#roToggle")) setView((v) => { v.ro = !v.ro; });
  if (e.target.closest("#swap")) {
    const sel = (n) => ctl.querySelector(`select[name=${n}]`).value;
    const a = sel("ma"), b = sel("mb");
    setView((v) => { v.ma = b; v.mb = a; });
  }
});
document.getElementById("copylink").addEventListener("click", async () => {
  const msg = document.getElementById("copied");
  try { await navigator.clipboard.writeText(location.href); msg.textContent = "Link copied."; }
  catch { msg.textContent = "Copy the address bar to share this view."; }
  setTimeout(() => (msg.textContent = ""), 2500);
});
window.addEventListener("hashchange", () => sample && render());
let lastW = window.innerWidth, resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (sample && Math.abs(window.innerWidth - lastW) > 40) { lastW = window.innerWidth; render(); } }, 150);
});
load();
