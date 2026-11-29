// Effective allometric exponent (elasticity) of every registry model, from the site's own engine.
//
//   e_W   = d ln(y) / d ln(weight)   at fixed height, age, sex
//   e_H   = d ln(y) / d ln(height)   at fixed weight, age, sex
//   e_BSA = e_W / 0.425              elasticity with respect to DuBois BSA along the weight path
//                                    (DuBois: BSA ∝ H^0.725 · W^0.425, so d ln BSA / d ln W = 0.425 exactly).
//                                    For any model that depends on body size only through DuBois BSA,
//                                    this IS d ln(y)/d ln(BSA). For OMAM (height and weight separately)
//                                    it is the BSA-equivalent exponent for gaining/losing weight at a
//                                    fixed height, which is the obesity direction.
// Each is computed for y = predicted median (mean) and y = ULN (z = +1.96 or published limit).
//
// Usage (repo root as working directory):
//   node analysis/elasticity.mjs                       -> grid only
//   node analysis/elasticity.mjs --people <file.csv>   -> grid + one row per person × model
// Options:
//   --out <dir>            output folder (default analysis/output/elasticity)
//   --sites sov,aao,...    sites for the per-person file (default sov; the grid always has all sites)
//   --height-m 175.5 --height-f 161.5   reference heights (cm) for the grid
//   --ages 30,50,70        ages for the grid
// People CSV: needs columns sex (male/female or 1/2 as in RIAGENDR), age, height_cm, weight_kg.
// Rename with --col-sex RIAGENDR --col-age RIDAGEYR --col-height BMXHT --col-weight BMXWT if needed.
// Every other column (SEQN, survey weights, strata, PSU …) is passed through unchanged.

import fs from "node:fs";
import path from "node:path";
import registry from "../registry/index.js";
import { score } from "../lib/evaluator.js";

// ── args ────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const OUT = arg("out", "analysis/output/elasticity");
const PEOPLE = arg("people", null);
const SITES = arg("sites", "sov").split(",");
const H_REF = { male: +arg("height-m", 175.5), female: +arg("height-f", 161.5) };
const AGES = arg("ages", "30,50,70").split(",").map(Number);
const COL = {
  sex: arg("col-sex", "sex"), age: arg("col-age", "age"),
  height: arg("col-height", "height_cm"), weight: arg("col-weight", "weight_kg"),
};
fs.mkdirSync(OUT, { recursive: true });

// ── model classification (from the mean spec, so it can't drift from the registry) ──
const BODY_VARS = new Set(["height_cm", "height_m", "weight_kg", "bmi", "bsa_dubois", "bsa_mosteller", "bsa_haycock", "bsa_gehan"]);
function classify(m) {
  const mean = m.mean;
  const vars = mean.type === "linear" ? mean.terms.map((t) => t.var)
    : mean.type === "power" ? mean.factors.map((f) => f.var)
    : mean.type === "table" ? [mean.var] : [];
  const body = vars.filter((v) => BODY_VARS.has(v));
  const scaler = body.length === 0 ? "none"
    : body.every((v) => v.startsWith("bsa_")) ? "bsa"
    : body.every((v) => v.startsWith("height")) ? "height"
    : "height+weight";
  let kind;
  if (mean.type === "constant") kind = "absolute";
  else if (mean.type === "power") kind = "allometric";
  else if (mean.type === "linear" && mean.intercept == null && mean.terms.length === 1 && !mean.outcome && !mean.terms[0].transform) kind = "ratio";
  else kind = "equation";
  return { kind, scaler, bsaFormula: body.find((v) => v.startsWith("bsa_")) ?? "" };
}

const MODELS = registry.flatMap((ref) => ref.models
  .filter((m) => m.status !== "suppressed")
  .map((m) => ({ ref, m, ...classify(m) })));

// ── elasticity by central difference on the log scale ───────────────────────
const H = 0.005;
const DUBOIS_W = 0.425;
const applies = (m, inp) => !m.when || Object.entries(m.when).every(([k, c]) =>
  Array.isArray(c) ? (c[0] == null || inp[k] >= c[0]) && (c[1] == null || inp[k] < c[1]) : inp[k] === c);

function elasticities(ref, m, inp) {
  const s0 = score(ref, m, inp, null);
  if (s0.missing || s0.pred == null) return null;
  const d = (key, field) => {
    const up = score(ref, m, { ...inp, [key]: inp[key] * (1 + H) }, null)[field];
    const dn = score(ref, m, { ...inp, [key]: inp[key] * (1 - H) }, null)[field];
    return (Math.log(up) - Math.log(dn)) / (Math.log(1 + H) - Math.log(1 - H));
  };
  const eW = d("weight_kg", "pred"), eH = d("height_cm", "pred");
  const hasUln = s0.uln != null;
  const eWu = hasUln ? d("weight_kg", "uln") : null, eHu = hasUln ? d("height_cm", "uln") : null;
  return {
    pred_mm: s0.pred, uln_mm: s0.uln,
    eW_mean: eW, eH_mean: eH, eBSA_mean: eW / DUBOIS_W,
    eW_uln: eWu, eH_uln: eHu, eBSA_uln: hasUln ? eWu / DUBOIS_W : null,
  };
}

const dubois = (h, w) => 0.007184 * h ** 0.725 * w ** 0.425;
const weightFor = (bsa, h) => (bsa / (0.007184 * h ** 0.725)) ** (1 / DUBOIS_W);

// ── CSV helpers ─────────────────────────────────────────────────────────────
const esc = (v) => v == null || (typeof v === "number" && !Number.isFinite(v)) ? "NA"
  : typeof v === "number" ? +v.toPrecision(7) : /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v;
function writeCsv(file, rows) {
  const cols = Object.keys(rows[0]);
  const body = rows.map((r) => cols.map((c) => esc(r[c])).join(",")).join("\n");
  fs.writeFileSync(file, cols.join(",") + "\n" + body + "\n");
  console.log(`wrote ${file} (${rows.length} rows)`);
}
function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const split = (l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).slice(0, -1).map((x) => x.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"'));
  const cols = split(head);
  return lines.map((l) => Object.fromEntries(split(l).map((v, i) => [cols[i], v])));
}

const meta = ({ ref, m, kind, scaler, bsaFormula }) => ({
  ref: ref.id, ref_label: ref.label, model: m.id, model_label: m.label ?? m.id,
  site: m.measurement.site, edge: m.measurement.edge, phase: m.measurement.phase ?? "",
  status: m.status, kind, scaler, bsa_formula: bsaFormula,
  choice: m.choice?.label ?? "", choice_default: m.choice ? !!m.choice.default : true,
  dist: m.dist ?? "normal",
});

// ── 1. grid: sex × age × BSA (weight path at sex-specific reference height) ──
const grid = [];
for (const sex of ["male", "female"]) for (const age of AGES) for (let b = 1.30; b <= 3.0001; b += 0.02) {
  const inp = { sex, age, height_cm: H_REF[sex], weight_kg: weightFor(b, H_REF[sex]) };
  for (const x of MODELS) {
    if (!applies(x.m, inp)) continue;
    const e = elasticities(x.ref, x.m, inp);
    if (!e) continue;
    grid.push({ ...meta(x), sex, age, height_cm: inp.height_cm, weight_kg: inp.weight_kg,
      bmi: inp.weight_kg / (inp.height_cm / 100) ** 2, bsa: dubois(inp.height_cm, inp.weight_kg), ...e });
  }
}
writeCsv(path.join(OUT, "elasticity_grid.csv"), grid);

// ── 2. per person (optional) ────────────────────────────────────────────────
if (PEOPLE) {
  const people = readCsv(PEOPLE);
  const sexOf = (v) => ({ 1: "male", 2: "female", male: "male", female: "female", m: "male", f: "female" })[String(v).toLowerCase()];
  const out = [];
  let skipped = 0;
  for (const p of people) {
    const inp = { sex: sexOf(p[COL.sex]), age: +p[COL.age], height_cm: +p[COL.height], weight_kg: +p[COL.weight] };
    if (!inp.sex || ![inp.age, inp.height_cm, inp.weight_kg].every(Number.isFinite)) { skipped++; continue; }
    const pass = Object.fromEntries(Object.entries(p).filter(([k]) => !Object.values(COL).includes(k)));
    for (const x of MODELS) {
      if (!SITES.includes(x.m.measurement.site) || !applies(x.m, inp)) continue;
      const e = elasticities(x.ref, x.m, inp);
      if (!e) continue;
      out.push({ ...pass, ...meta(x), sex: inp.sex, age: inp.age, height_cm: inp.height_cm, weight_kg: inp.weight_kg,
        bmi: inp.weight_kg / (inp.height_cm / 100) ** 2, bsa: dubois(inp.height_cm, inp.weight_kg), ...e });
    }
  }
  if (skipped) console.log(`skipped ${skipped} people with missing sex/age/height/weight`);
  writeCsv(path.join(OUT, "elasticity_people.csv"), out);
}
