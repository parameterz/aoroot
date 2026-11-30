// Population view (population.html): every person in the NHANES sample scored by every
// model that applies to them, with the site's own engine. No DOM here, so it is testable
// in Node. The sample is self-weighting (drawn in proportion to the exam weights), so each
// row stands for the same share of US adults and plain counts are population estimates.

import { score } from "../lib/evaluator.js";
import { modelsForSite, applyChoices } from "../lib/conventions.js";
import { convFromCode, picksFor, sdVariantFor } from "../lib/state.js";
import { covariates } from "../lib/covariates.js";
import { methodOf, refShort, methodText } from "./curve.js";

/** Default comparison: the guideline's BSA ratio vs a height-only equation (the poster's pair). */
export const DEFAULT_A = "lang2015.bsar";
export const DEFAULT_B = "devereux2012.ht";
export const BMI_CLASSES = [
  { label: "<18.5", lo: -Infinity, hi: 18.5 }, { label: "18.5–24.9", lo: 18.5, hi: 25 },
  { label: "25–29.9", lo: 25, hi: 30 }, { label: "30–34.9", lo: 30, hi: 35 },
  { label: "35–39.9", lo: 35, hi: 40 }, { label: "≥40", lo: 40, hi: Infinity },
];
export const bmiClassOf = (bmi) => BMI_CLASSES.findIndex((c) => bmi >= c.lo && bmi < c.hi);

/** Rows of one sex from the sample file: [age, height_cm, weight_kg] → body objects. */
export function bodies(sample, sex) {
  const key = sex === "male" ? "male" : "female";
  return sample[key].map(([age, height_cm, weight_kg], i) => {
    const p = { sex: key, age, height_cm, weight_kg };
    const c = covariates(p);
    return { i, ...p, bmi: c.bmi, bsa: c.bsa_dubois };
  });
}

/**
 * Score every body with every model at a site.
 * @returns {{ models: { key, ref, refIndex, method, label, refLabel }[], rows: { body, vals: Record<string, { pred, uln, extrap }> }[] }}
 */
export function scorePopulation(registry, state, site, people) {
  const conv = convFromCode(state.conv[site]);
  const seen = new Map();
  const rows = people.map((body) => {
    const vals = {};
    registry.forEach((ref, refIndex) => {
      const picks = picksFor(state, ref.id);
      for (const model of applyChoices(modelsForSite(ref, body, site, conv), picks)) {
        const method = methodOf(model);
        const key = `${ref.id}.${method}`;
        if (vals[key]) continue;
        const r = score(ref, model, body, null, { sdVariant: sdVariantFor(state, ref.id, model.id) });
        if (r.missing || r.uln == null) continue;
        vals[key] = { pred: r.pred, uln: r.uln, extrap: r.extrapolated.length > 0 };
        if (!seen.has(key)) seen.set(key, { key, ref, refIndex, method, label: `${refShort(ref).split(" ")[0]} ${methodText(method)}`, refLabel: ref.label });
      }
    });
    return { body, vals };
  });
  const order = (m) => m.refIndex * 100 + ["abs", "htr", "bsar", "wtr", "ht", "bsa", "wt", "htwt"].indexOf(m.method);
  return { models: [...seen.values()].sort((a, b) => order(a) - order(b)), rows };
}

/** Each person's A − B (upper limits, mm), where both models apply. */
export function differences(rows, a, b) {
  return rows.filter((r) => r.vals[a] && r.vals[b]).map((r) => ({ row: r, d: r.vals[a].uln - r.vals[b].uln }));
}

/** Share of people (both models applying) with A ≥ B + thr, B ≥ A + thr, or within thr of each other (agree), overall and by BMI class. */
export function summarize(rows, a, b, thr) {
  const diffs = differences(rows, a, b);
  const pct = (k, n) => (n ? (100 * k) / n : null);
  const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); const m = s.length / 2; return s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2; };
  const tally = (ds) => ({
    n: ds.length,
    aHigher: pct(ds.filter((x) => x.d >= thr).length, ds.length),
    bHigher: pct(ds.filter((x) => x.d <= -thr).length, ds.length),
    agree: pct(ds.filter((x) => x.d > -thr && x.d < thr).length, ds.length),
    medA: median(ds.map((x) => x.row.vals[a].uln)), medB: median(ds.map((x) => x.row.vals[b].uln)),
  });
  return {
    all: { ...tally(diffs), of: rows.length },
    byBmi: BMI_CLASSES.map((c, k) => ({ ...c, ...tally(diffs.filter((x) => bmiClassOf(x.row.body.bmi) === k)),
      share: pct(rows.filter((r) => bmiClassOf(r.body.bmi) === k).length, rows.length) })),
  };
}

/**
 * Does a cloud collapse onto lines? Checks the points themselves, not the model's formula,
 * so any model (or A − B) that depends on nothing but the x-axis variable is caught, including
 * models split into age groups (one line per group).
 * @param pts [{ x, y }]
 * @returns {{ kind: "flat", value } | { kind: "steps", n } | { kind: "curve" } | { kind: "curves", n } | null}
 */
export function collapse(pts) {
  if (pts.length < 10) return null;
  const key = (y) => Math.round(y * 20); // 0.05 mm
  const ys = new Set(pts.map((p) => key(p.y)));
  if (ys.size === 1) return { kind: "flat", value: pts[0].y };
  if (ys.size <= 8) return { kind: "steps", n: ys.size };
  // At each x (to 0.1), how many different values? Always one: a single line; always a few: that many lines.
  const byX = new Map();
  for (const p of pts) {
    const k = Math.round(p.x * 10);
    if (!byX.has(k)) byX.set(k, { n: 0, ys: new Set() });
    const r = byX.get(k); r.n++; r.ys.add(key(p.y));
  }
  const shared = [...byX.values()].filter((r) => r.n > 1);
  if (shared.reduce((a, r) => a + r.n, 0) < pts.length * 0.3) return null; // too few repeated x values to judge
  const most = Math.max(...shared.map((r) => r.ys.size));
  if (most === 1) return { kind: "curve" };
  // Several lines: distinct values per x stay small even where many people share an x.
  const crowded = shared.filter((r) => r.n >= 6);
  return most <= 8 && crowded.length && crowded.every((r) => r.ys.size <= 8 && r.ys.size < r.n) ? { kind: "curves", n: most } : null;
}

/** x value of a body on an axis. */
export const X_OF = { wt: (b) => b.weight_kg, bmi: (b) => b.bmi, ht: (b) => b.height_cm, age: (b) => b.age };
export const X_LABEL = { wt: "Weight (kg)", bmi: "BMI (kg/m²)", ht: "Height (cm)", age: "Age (years)" };

/** Quantile of a numeric array (linear interpolation). */
export function quantile(xs, p) {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return null;
  const h = (s.length - 1) * p, lo = Math.floor(h);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo);
}
