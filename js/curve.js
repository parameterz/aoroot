// Data for the curve charts (explore.html and the details sheet): predicted diameter and
// upper limit of normal for each model, sweeping one input (height, age or weight) with
// everything else held at the patient's values. No DOM here, so it is testable in Node.
//
// The unit is a MODEL, not a reference: a reference with an absolute range, two ratios and
// two equations draws five lines. Each model is named by a short method code derived from
// its components (abs, htr, bsar, ht, bsa, htwt, …), so links survive registry edits.

import { score } from "../lib/evaluator.js";
import { modelsForSite, applyChoices } from "../lib/conventions.js";
import { convFromCode, picksFor, sdVariantFor } from "../lib/state.js";
import { scalingOf, componentsOf, isUnadjusted } from "../lib/describe.js";
import { HEIGHT_RANGE, BMI_RANGE } from "../lib/population.js";

const SIZE_ORDER = ["ht", "wt", "bsa", "bmi"];
/** Method code for a model: "abs" (no body size), "<size>r" for a simple ratio, else the sizes joined ("htwt"). */
export function methodOf(model) {
  const c = componentsOf(model);
  if (isUnadjusted(c)) return "abs";
  const s = [...c.size].sort((a, b) => SIZE_ORDER.indexOf(a) - SIZE_ORDER.indexOf(b)).join("");
  return c.ratio ? s + "r" : s;
}
/** Line style family: equation (solid) · ratio (dashed) · abs (dotted). */
export const styleOf = (method) => (method === "abs" ? "abs" : method.endsWith("r") ? "ratio" : "eq");
/** Short method text for labels and chips. */
export function methodText(method) {
  if (method === "abs") return "abs";
  const T = { ht: "ht", wt: "wt", bsa: "BSA", bmi: "BMI" };
  if (method.endsWith("r")) return "÷" + T[method.slice(0, -1)];
  return (method.match(/ht|wt|bsa|bmi/g) ?? []).map((k) => T[k]).join("+") + " eq";
}

/** Short reference name for labels: "WASE (Patel 2022)" → "WASE", "Yao 2026 (OMAM)" → "Yao 2026". */
export const refShort = (ref) => ref.label.replace(/\s*\(.*\)$/, "").replace(/^ASE\/EACVI 2015$/, "ASE 2015");

/** Hash axis code ↔ input variable. */
export const AXIS_VAR = { ht: "height_cm", age: "age", wt: "weight_kg" };
export const AXIS_LABEL = { ht: "Height (cm)", age: "Age (years)", wt: "Weight (kg)" };

/**
 * x range for an axis, kept to where real adults are (NHANES 1st–99th percentiles), and
 * widened to include the patient. Weight comes from the BMI range at the patient's height.
 * @returns {{ min, max, step }}
 */
export function sweepRange(axis, p) {
  let min, max, step, at;
  if (axis === "age") { [min, max] = [18, 85]; step = 0.5; at = p.age; }
  else if (axis === "ht") { [min, max] = HEIGHT_RANGE[p.sex] ?? [145, 195]; step = 1; at = p.height_cm; }
  else {
    const m2 = (p.height_cm / 100) ** 2;
    const [lo, hi] = BMI_RANGE[p.sex] ?? [17, 55];
    [min, max] = [Math.floor(lo * m2), Math.ceil(hi * m2)]; step = 1; at = p.weight_kg;
  }
  if (at != null) { min = Math.min(min, Math.floor(at - step * 3)); max = Math.max(max, Math.ceil(at + step * 3)); }
  return { min, max, step };
}

/** BMI markers along the top of the weight axis, at the patient's height. */
export const BMI_MARKS = [18.5, 25, 30, 35, 40];
export const bmiMarks = (height_cm, [min, max]) =>
  BMI_MARKS.map((b) => ({ x: b * (height_cm / 100) ** 2, label: `BMI ${b}` })).filter((m) => m.x >= min && m.x <= max);

/** The models of one reference that apply to this patient at this site (choices applied). */
function modelsAt(ref, input, site, conv, picks) {
  return applyChoices(modelsForSite(ref, input, site, conv), picks);
}

/**
 * Every model that applies to this patient, as a curve: one series per (reference, method).
 * Along the sweep a series follows its method, so WASE's age groups join up on the age axis.
 * @returns {{ ref, model, key, method, style, refIndex, label, sub, pts: ({ x, pred, uln, extrap } | null)[] }[]}  (mm)
 */
export function modelSeries(registry, state, site, axis = "ht", opts = {}) {
  const p = state.patient;
  const conv = convFromCode(state.conv[site]);
  const xVar = AXIS_VAR[axis];
  const { min, max, step } = opts.range ?? sweepRange(axis, p);
  const out = [];
  registry.forEach((ref, refIndex) => {
    if (opts.refId && ref.id !== opts.refId) return;
    const picks = picksFor(state, ref.id);
    const atPatient = modelsAt(ref, p, site, conv, picks);
    const seen = new Set();
    for (const kind of atPatient) {
      const method = methodOf(kind);
      if (seen.has(method)) continue; // two models with one method (a future registry edit): first wins
      seen.add(method);
      const pts = [];
      for (let x = min; x <= max + 1e-9; x += step) {
        const input = { ...p, [xVar]: x };
        const model = modelsAt(ref, input, site, conv, picks).find((m) => methodOf(m) === method);
        if (!model) { pts.push(null); continue; }
        const r = score(ref, model, input, null, { sdVariant: sdVariantFor(state, ref.id, model.id) });
        if (r.missing) { pts.push(null); continue; }
        pts.push({ x, pred: r.pred, uln: r.uln, extrap: r.extrapolated.length > 0 });
      }
      out.push({ ref, model: kind, key: `${ref.id}.${method}`, method, style: styleOf(method), refIndex,
        label: `${refShort(ref).split(" ")[0]} ${methodText(method)}`, sub: scalingOf(kind), pts });
    }
  });
  return out;
}

/** Which series a quick look draws. */
export function inLook(look, s) {
  const c = componentsOf(s.model);
  switch (look) {
    case "ase": return s.ref.id === "lang2015";
    case "ht": return c.size.length === 1 && c.size[0] === "ht";
    case "age": return !!c.age;
    case "eq": return s.style === "eq";
    case "ratio": return s.style === "ratio";
    default: return true;
  }
}

/** Does a `cr` token pick this series? "<ref>" picks all its models, "<ref>.<method>" one. */
export const crPicks = (tokens, s) => tokens.includes(s.ref.id) || tokens.includes(s.key);

/**
 * Smallest `cr` list for a set of shown series: a reference whose every model is shown
 * collapses to its id.
 */
export function crFor(series, shownKeys) {
  const out = [];
  const refs = [...new Set(series.map((s) => s.ref.id))];
  for (const id of refs) {
    const mine = series.filter((s) => s.ref.id === id);
    const on = mine.filter((s) => shownKeys.has(s.key));
    if (!on.length) continue;
    if (on.length === mine.length) out.push(id); else out.push(...on.map((s) => s.key));
  }
  return out;
}

// ── Back-compat for the details sheet: one reference's height-based model plus its flat line.
const unadjusted = (m) => isUnadjusted(componentsOf(m));
function curveModel(models, axis) {
  const adj = models.filter((m) => !unadjusted(m));
  if (axis === "wt") {
    const usesWt = adj.filter((x) => componentsOf(x).size.some((k) => k !== "ht"));
    return usesWt.find((x) => !componentsOf(x).ratio) ?? usesWt[0] ?? adj[0]; // an equation, else a ratio
  }
  return adj.find((x) => /height/.test(scalingOf(x))) ?? adj[0];
}
/**
 * One reference's curve for the details sheet and the thresholds band: its size-adjusted
 * model (height-based on the height and age axes, weight-using on the weight axis) plus its
 * flat unadjusted line, in the shape drawCurveCard's classic mode expects (unadj flag).
 */
export function sheetSeries(registry, state, site, axis, refId, range) {
  const all = modelSeries(registry, state, site, axis, { refId, range });
  if (!all.length) return { curve: null, curveUnadj: null };
  const pick = curveModel(all.map((s) => s.model), axis);
  const curve = all.find((s) => s.model === pick);
  const un = all.find((s) => s.method === "abs");
  return {
    curve: curve && { ...curve, colorIndex: curve.refIndex, unadj: false },
    curveUnadj: un && { ...un, colorIndex: un.refIndex, unadj: true, label: `${refShort(un.ref)}, no body size` },
  };
}
