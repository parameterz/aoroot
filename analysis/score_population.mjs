// Score a population against every reference in the registry, using the site's own engine.
//
//   node analysis/score_population.mjs analysis/data/nhanes_adults.csv analysis/data/limits.csv
//
// Input CSV (header required): id, sex ("male"|"female"), age, height_cm, weight_kg
//   Extra columns (survey weight, BMI class, …) are ignored here; join them back in R by id.
//
// Output: one row per person × site × model, with the predicted value and the normal
// limits in mm. No diameters are scored here, because none are needed: for any diameter d,
//   abnormal (above)  ⇔  d > uln_mm      and      % predicted = 100 · d / pred_mm
// so R can classify any diameter (or grid of diameters) from this one file.
//
// What runs is exactly what the results page runs (js/results.js):
//   ASE/EACVI 2015 conventions (lib/conventions.js ASE_DEFAULT),
//   modelsForSite → applyChoices with no picks (each choice group's default, e.g. DuBois),
//   score() with ulnZ 1.96 (published interval for OMAM-style ratio models).
// Also written, flagged is_default = false: each SD variant a model offers
// (Devereux "consistency-corrected"), for sensitivity analysis.

import { createReadStream, createWriteStream } from "node:fs";
import { createInterface } from "node:readline";
import registry from "../registry/index.js";
import { SITES, modelsForSite, applyChoices } from "../lib/conventions.js";
import { score } from "../lib/evaluator.js";
import { covariates } from "../lib/covariates.js";
import { componentsOf, isUnadjusted, scalingOf, adjustsFor, shortLabel, authorYear } from "../lib/describe.js";
import { VERSION } from "../lib/version.js";

const [inPath, outPath] = process.argv.slice(2);
if (!inPath || !outPath) {
  console.error("usage: node analysis/score_population.mjs <people.csv> <limits.csv>");
  process.exit(2);
}

const COLS = [
  "id", "site", "ref_id", "ref", "ref_year", "model_id", "model", "scaling", "adjusts_for",
  "unadjusted", "ratio_index", "size_vars", "age_kind", "is_default", "sd_variant", "status",
  "extrapolated", "pred_mm", "uln_mm", "lln_mm", "limits", "missing",
];

const q = (v) => {
  if (v == null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const num = (x, d = 3) => (x == null || !Number.isFinite(x) ? "" : x.toFixed(d));

// Static model descriptions, computed once.
const describe = new Map();
for (const ref of registry)
  for (const m of ref.models) {
    const c = componentsOf(m);
    describe.set(`${ref.id}|${m.id}`, {
      ref: authorYear(ref), ref_year: ref.citation.year, model: shortLabel(ref, m),
      scaling: scalingOf(m), adjusts_for: adjustsFor(m),
      unadjusted: isUnadjusted(c), ratio_index: c.ratio, size_vars: c.size.join(";"),
      age_kind: c.age ? (c.age.kind === "band" ? `band ${c.age.text}` : "equation") : "none",
    });
  }

const out = createWriteStream(outPath);
out.write(COLS.join(",") + "\n");

const rl = createInterface({ input: createReadStream(inPath), crlfDelay: Infinity });
let header = null, nPeople = 0, nRows = 0, skipped = 0;

for await (const line of rl) {
  if (!line.trim()) continue;
  const f = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
  if (!header) { header = f; continue; }
  const r = Object.fromEntries(header.map((h, i) => [h, f[i]]));
  const p = { sex: r.sex, age: +r.age, height_cm: +r.height_cm, weight_kg: r.weight_kg === "" ? undefined : +r.weight_kg };
  if (!["male", "female"].includes(p.sex) || !Number.isFinite(p.age) || !Number.isFinite(p.height_cm)) { skipped++; continue; }
  covariates(p); // throws early on anything odd
  nPeople++;

  for (const site of SITES)
    for (const ref of registry) {
      const models = applyChoices(modelsForSite(ref, p, site)); // ASE default convention, default picks
      for (const model of models) {
        const variants = [null, ...(model.sd?.variants ?? []).map((v) => v.id)];
        for (const sdVariant of variants) {
          const s = score(ref, model, p, null, sdVariant ? { sdVariant } : {});
          const d = describe.get(`${ref.id}|${model.id}`);
          const row = {
            id: r.id, site, ref_id: ref.id, ...d, model_id: model.id,
            is_default: sdVariant == null, sd_variant: sdVariant ?? "", status: model.status,
            extrapolated: (s.extrapolated ?? []).join(";"),
            pred_mm: num(s.pred), uln_mm: num(s.uln), lln_mm: num(s.lln),
            limits: s.limits ?? "", missing: s.missing ?? "",
          };
          out.write(COLS.map((k) => q(row[k])).join(",") + "\n");
          nRows++;
        }
      }
    }
}
out.end();
await new Promise((res) => out.on("finish", res));
console.error(`aoroot engine v${VERSION}: ${nPeople} people → ${nRows} rows (${skipped} input rows skipped) → ${outPath}`);
