// Shared test logic. Runs every registry entry's schema check and `tests`
// block, plus convention-matching checks. Used by tests/run.js (Node) and tests.html (browser).

import registry from "../registry/index.js";
import { score } from "../lib/evaluator.js";
import { covariates, convert } from "../lib/covariates.js";
import { validate } from "../lib/validate.js";
import { modelsForSite, applyChoices } from "../lib/conventions.js";
import { THRESHOLDS, indexValue, diameterAt, appliesTo, crossoverHeight, cmrThreshold } from "../lib/thresholds.js";
import { scalingOf, adjustsFor, refClause, buildReport, authorYear, defaultReportChips, shortLabel, indexedReportLine, componentsOf, passesFilter, ageBandText, isUnadjusted, unadjustedDisagreement, disagreementText, byAdjustment, showZ } from "../lib/describe.js";
import { encodeHash, decodeHash, defaultState, checkMeasurement, convFromCode, picksFor, toggleFilter } from "../lib/state.js";
import { modelSeries, sheetSeries, methodOf, inLook, crFor, crPicks, sweepRange, bmiMarks } from "../js/curve.js";
import { bmiNote } from "../lib/body.js";
import { bodies, scorePopulation, summarize, differences, bmiClassOf, quantile, collapse, DEFAULT_A, DEFAULT_B } from "../js/popmodel.js";

const TOL = { pred: 0.001, z: 0.01, pctPred: 0.1, uln: 0.01, lln: 0.01, covariates: 0.001 };

/**
 * Run one reference's `tests` block. Each result lists every compared value
 * (expected, got, tolerance) so the verification page can show the working.
 */
export function runRefTests(ref) {
  return (ref.tests ?? []).map((t, i) => {
    const name = `${ref.id}: test ${i + 1} (${t.kind}${t.sdVariant ? `, ${t.sdVariant}` : ""})`;
    const tol = { ...TOL, ...t.tol };
    const rows = [];
    const cov = covariates(t.input);
    for (const [k, want] of Object.entries(t.expect.covariates ?? {}))
      rows.push({ what: k, want, got: cov[k], tol: tol.covariates, ok: Math.abs(cov[k] - want) <= tol.covariates });
    for (const [modelId, want] of Object.entries(t.expect)) {
      if (modelId === "covariates") continue;
      const model = ref.models.find((m) => m.id === modelId);
      const site = model.measurement.site;
      const y = t.y?.[site] == null ? null : convert(t.y[site], model.measurement.units, "mm");
      const r = score(ref, model, t.input, y, { sdVariant: t.sdVariant, ulnZ: t.ulnZ });
      const u = model.measurement.units;
      const got = { pred: r.published.pred, z: r.z, pctPred: r.pctPred, uln: r.uln == null ? null : convert(r.uln, "mm", u),
        lln: r.lln == null ? null : convert(r.lln, "mm", u) };
      for (const [k, w] of Object.entries(want))
        rows.push({ what: `${modelId}.${k}`, want: w, got: got[k], tol: tol[k], ok: got[k] != null && Math.abs(got[k] - w) <= tol[k] });
    }
    const fails = rows.filter((r) => !r.ok).map((r) => `${r.what} ${r.got?.toFixed(4)} ≠ ${r.want}`);
    return { name, kind: t.kind, source: t.source, input: t.input, y: t.y, sdVariant: t.sdVariant, rows, pass: fails.length === 0, detail: fails.join("; ") };
  });
}

/** @returns {{ name: string, pass: boolean, detail: string }[]} */
export function runAll(opts = {}) {
  const results = [];
  const check = (name, pass, detail = "") => results.push({ name, pass, detail });

  for (const ref of registry) {
    const problems = validate(ref);
    check(`${ref.id}: schema`, problems.length === 0, problems.join("; "));

    for (const r of runRefTests(ref)) check(r.name, r.pass, r.detail);
  }
  // Convention matching: which models each reference offers for a site + convention.
  const P = { sex: "male", age: 40, height_cm: 175, weight_kg: 70 };
  const II_ED = { edge: "inner", phase: "end-diastole", view: "parasternal long axis" };
  const expectations = [
    ["devereux2012", "sov", undefined, ["sov-bsa", "sov-height"]],
    ["devereux2012", "annulus", undefined, ["annulus-bsa", "annulus-height"]],
    ["devereux2012", "sov", II_ED, []],
    ["saura2017", "sov", undefined, ["sov-ll-ed-ht", "sov-ll-ed-bsa"]],
    ["saura2017", "annulus", undefined, ["annulus-ii-ms-ht", "annulus-ii-ms-bsa"]],
    ["saura2017", "aao", II_ED, ["aao-ii-ed-ht", "aao-ii-ed-bsa"]],  // Table 5 regressions suppressed (rule 7)
    ["yao2026", "annulus", undefined, []],
    ["campens2014", "aao", undefined, ["aao-dubois", "aao-haycock"]],
    ["campens2014", "annulus", undefined, []],
    ["yao2026", "annulus", { edge: "leading", phase: "end-diastole", view: "parasternal long axis" }, ["annulus-combined", "annulus-chinese", "annulus-italian"]],
    ["yao2026", "sov", undefined, ["sov-combined", "sov-chinese", "sov-italian"]],
    ["muraru2014", "sov", undefined, ["sov-ll-ed-ht", "sov-ll-ed-bsa"]],
    ["muraru2014", "stj", II_ED, ["stj-ii-ed-ht"]],  // stj-ii-ed-bsa suppressed
    ["muraru2014", "annulus", undefined, []],
    ["lang2015", "sov", undefined, ["sov-bsa", "sov-abs"]],
    ["lang2015", "annulus", undefined, ["annulus-bsa", "annulus-abs"]],
    ["lang2015", "sov", II_ED, []],
    ["mirea2013", "sov", undefined, []],
    ["mirea2013", "aao", II_ED, ["aao-bsa-40to49"]],
    ["mirea2013", "annulus", II_ED, ["annulus-bsa-40to49"]],
    ["patel2022", "sov", undefined, ["sov-abs-18to40", "sov-bsa-18to40", "sov-ht-18to40", "sov-fig-bsa-18to40", "sov-fig-ht-18to40"]],
  ];
  for (const [refId, site, conv, want] of expectations) {
    const ref = registry.find((r) => r.id === refId);
    const got = modelsForSite(ref, P, site, conv).map((m) => m.id).sort();
    const label = `conventions: ${refId} ${site} ${conv ? `${conv.edge}/${conv.phase}` : "ASE default"}`;
    check(label, JSON.stringify(got) === JSON.stringify([...want].sort()), `got [${got}]`);
  }
  // Choices: one model per choice group (default unless picked).
  {
    const yao = registry.find((r) => r.id === "yao2026");
    const cam = registry.find((r) => r.id === "campens2014");
    const ids = (ms) => ms.map((m) => m.id).sort().join(",");
    check("choices: Yao SoV default = combined", ids(applyChoices(modelsForSite(yao, P, "sov"))) === "sov-combined");
    check("choices: Yao SoV pick = chinese", ids(applyChoices(modelsForSite(yao, P, "sov"), { "sov-population": "sov-chinese" })) === "sov-chinese");
    check("choices: Campens AAo default = DuBois", ids(applyChoices(modelsForSite(cam, P, "aao"))) === "aao-dubois");
    check("choices: bad pick falls back to default", ids(applyChoices(modelsForSite(cam, P, "sov"), { "sov-bsa": "nonsense" })) === "sov-dubois");
  }

  // State ↔ hash.
  {
    const st = defaultState();
    Object.assign(st.patient, { sex: "female", age: 65.5, height_cm: 160, weight_kg: 60 });
    Object.assign(st.y, { sov: 36, annulus: 21 });
    st.conv.annulus = "ll-ed";
    st.view.units = "cm";
    st.view.picks["yao2026.sov-population"] = "sov-italian";
    st.view.sd["devereux2012.sov-height"] = "consistency-corrected";
    const h = encodeHash(st);
    check("hash: encodes only what is set", h === "#sex=f&age=65.5&ht=160&wt=60&ann=21&ann_c=ll-ed&sov=36&u=cm&pick.yao2026.sov-population=sov-italian&sd.devereux2012.sov-height=consistency-corrected", h);
    const back = decodeHash(h);
    check("hash: round trip", JSON.stringify(back.state) === JSON.stringify(st) && back.errors.length === 0, JSON.stringify(back));
    check("hash: picksFor", JSON.stringify(picksFor(back.state, "yao2026")) === JSON.stringify({ "sov-population": "sov-italian" }));
    const bad = decodeHash("#sex=x&age=-3&ht=170&sov=abc&stj=500&aao_c=zz");
    check("hash: bad values dropped and reported", bad.errors.length === 5 && bad.state.patient.height_cm === 170 && bad.state.y.sov === null, bad.errors.join("; "));
    check("hash: default conventions omitted", encodeHash(defaultState()) === "#");
    check("conv: ii-ms", JSON.stringify(convFromCode("ii-ms")) === JSON.stringify({ edge: "inner", phase: "mid-systole", view: "parasternal long axis" }));
  }

  // Descriptions and report text.
  {
    const get = (r, m) => { const ref = registry.find((x) => x.id === r); return [ref, ref.models.find((x) => x.id === m)]; };
    const cases = [
      ["saura2017", "sov-ll-ed-ht", "ratio to height", "sex and height"],
      ["devereux2012", "sov-height", "height", "age, sex and height"],
      ["campens2014", "sov-dubois", "BSA (log scale)", "age, sex and BSA"],
      ["patel2022", "sov-abs-over65", "none (absolute)", "age group and sex"],
      ["yao2026", "sov-combined", "height and weight (allometric)", "age, sex, height and weight"],
    ];
    for (const [r, m, sc, adj] of cases) {
      const [, model] = get(r, m);
      check(`describe: ${r}/${m}`, scalingOf(model) === sc && adjustsFor(model) === adj, `${scalingOf(model)} | ${adjustsFor(model)}`);
    }
    // Component chips (percent-of-predicted card), derived from the equations.
    const chipCases = [
      ["saura2017", "sov-ll-ed-ht", { size: ["ht"], ratio: true, age: null, tag: null }],
      ["devereux2012", "sov-bsa", { size: ["bsa"], ratio: false, age: { kind: "eq" }, tag: null }],
      ["campens2014", "sov-dubois", { size: ["bsa"], ratio: false, age: { kind: "eq" }, tag: null }],
      ["patel2022", "sov-bsa-41to65", { size: ["bsa"], ratio: true, age: { kind: "band", text: "41–65" }, tag: null }],
      ["patel2022", "sov-fig-ht-over65", { size: ["ht"], ratio: false, age: { kind: "band", text: ">65" }, tag: "nomogram" }],
      ["yao2026", "sov-combined", { size: ["ht", "wt"], ratio: false, age: { kind: "eq" }, tag: "allometric" }],
    ];
    for (const [r, m, want] of chipCases) {
      const [, model] = get(r, m);
      const got = componentsOf(model);
      check(`chips: ${r}/${m}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
    }
    check("chips: age band text", ageBandText([18, 41]) === "18–40" && ageBandText([66, null]) === ">65");
    const wase = componentsOf(get("patel2022", "sov-bsa-41to65")[1]), dev = componentsOf(get("devereux2012", "sov-bsa")[1]);
    check("filter: age + ratio keeps WASE ratio, drops Devereux", passesFilter(wase, ["age", "ratio"]) && !passesFilter(dev, ["age", "ratio"]));
    check("filter: eq keeps Devereux; ht drops it", passesFilter(dev, ["eq", "bsa"]) && !passesFilter(dev, ["ht"]) && passesFilter(dev, []));
    const fh = decodeHash("#sex=m&f=age,ratio,eq,zz");
    check("hash: filter decoded, one kind only, bad token reported", JSON.stringify(fh.state.view.filter) === '["age","ratio"]' && fh.errors.length === 1, JSON.stringify(fh));
    check("hash: filter encoded", encodeHash(fh.state).endsWith("&f=age,ratio"), encodeHash(fh.state));

    // Unadjusted (no body size) models: the "none" filter token and the disagreement call-out.
    const aseAbs = componentsOf(get("lang2015", "sov-abs")[1]), waseAbs = componentsOf(get("patel2022", "sov-abs-41to65")[1]);
    check("unadjusted: ASE and WASE absolute have no body size; ASE BSA does",
      isUnadjusted(aseAbs) && isUnadjusted(waseAbs) && !isUnadjusted(componentsOf(get("lang2015", "sov-bsa")[1])));
    check("filter: none keeps absolute only; eq and ratio drop it",
      passesFilter(aseAbs, ["none"]) && passesFilter(waseAbs, ["age", "none"]) && !passesFilter(dev, ["none"]) && !passesFilter(aseAbs, ["eq"]) && !passesFilter(aseAbs, ["ratio"]));
    check("filter: none and a body-size component replace each other",
      JSON.stringify(toggleFilter(["age", "bsa", "eq"], "none")) === '["age","none"]' && JSON.stringify(toggleFilter(["age", "none"], "ht")) === '["age","ht"]'
      && JSON.stringify(toggleFilter(["none"], "none")) === "[]");
    const fn = decodeHash("#sex=m&f=bsa,none");
    check("hash: none after a size component is dropped", JSON.stringify(fn.state.view.filter) === '["bsa"]', JSON.stringify(fn.state.view.filter));
    const row = (c, outside) => ({ comps: c, outside, hasRange: true });
    const missed = unadjustedDisagreement([row(aseAbs, null), row(waseAbs, null), row(dev, "above"), row(wase, "above"), row(dev, null)]);
    check("disagreement: missed by the sex-only limits", missed?.kind === "missed" && missed.adj.above === 2 && missed.adj.n === 3,
      JSON.stringify(missed));
    check("disagreement: text", disagreementText(missed) === "Within the unadjusted (sex-only) limits, but above the upper limit in 2 of 3 size-adjusted models.", disagreementText(missed));
    const over = unadjustedDisagreement([row(aseAbs, "above"), row(dev, null), row(wase, null), row(dev, "above")]);
    check("disagreement: overcalled", over?.kind === "overcalled" && disagreementText(over) === "Above the unadjusted (sex-only) limit, but within normal limits in 2 of 3 size-adjusted models.", disagreementText(over));
    const split = unadjustedDisagreement([row(aseAbs, "above"), row(waseAbs, null), row(dev, null), row(wase, null)]);
    check("disagreement: split", split?.kind === "split" && disagreementText(split) === "Above the upper limit in 1 of 2 unadjusted (sex-only) models, but in none of 2 size-adjusted models.", disagreementText(split));
    check("disagreement: none when they agree, or a group is missing",
      unadjustedDisagreement([row(aseAbs, "above"), row(dev, "above")]) === null && unadjustedDisagreement([row(dev, "above")]) === null
      && unadjustedDisagreement([row(aseAbs, null), row(dev, "above"), row(wase, null)]) === null);

    // Display order within a reference: unadjusted → ratio → equation, then fewest inputs (BSA counts 2).
    const ids = (r, site, input = { sex: "male", age: 50, height_cm: 175, weight_kg: 75 }) =>
      byAdjustment(applyChoices(modelsForSite(registry.find((x) => x.id === r), input, site), {})).map((m) => m.id).join(",");
    check("order: WASE abs, ÷ht, ÷BSA, ht nomogram, BSA nomogram",
      ids("patel2022", "sov") === "sov-abs-41to65,sov-ht-41to65,sov-bsa-41to65,sov-fig-ht-41to65,sov-fig-bsa-41to65", ids("patel2022", "sov"));
    check("order: ASE abs before BSA", ids("lang2015", "sov") === "sov-abs,sov-bsa", ids("lang2015", "sov"));
    check("order: MATEAR abs, ÷ht, ÷BSA", ids("carrero2025", "sov") === "sov-abs,sov-ht,sov-bsa", ids("carrero2025", "sov"));
    check("order: Devereux height model before BSA", ids("devereux2012", "sov") === "sov-height,sov-bsa", ids("devereux2012", "sov"));
    {
      const lang = registry.find((x) => x.id === "lang2015"), abs = get("lang2015", "sov-abs")[1], bsa = get("lang2015", "sov-bsa")[1];
      const res = { z: 1.33, pctPred: 112, uln: 39.9, lln: 28.1, outside: null };
      const chipsAll = { ...defaultReportChips(), z: true };
      check("no z for unadjusted: display and report", !showZ(abs) && showZ(bsa)
        && !/z = /.test(refClause(res, lang, abs, "mm", chipsAll)) && /z = \+1\.33/.test(refClause(res, lang, bsa, "mm", chipsAll)),
        refClause(res, lang, abs, "mm", chipsAll));
    }

    // Curve: the unadjusted series is its own, flat against height.
    {
      const st = defaultState();
      Object.assign(st.patient, { sex: "male", age: 50, height_cm: 175, weight_kg: 75 });
      st.y.sov = 38;
      // Curves are per model: every model that applies, keyed <ref>.<method>.
      const ser = modelSeries(registry, st, "sov", "ht");
      const ase = ser.filter((x) => x.ref.id === "lang2015");
      const flat = ase.find((x) => x.method === "abs");
      const ys = flat?.pts.filter(Boolean).map((q) => q.pred) ?? [];
      check("curve: ASE has a BSA-ratio series and a flat absolute one",
        ase.map((x) => x.key).join(",") === "lang2015.bsar,lang2015.abs" && ys.length > 10 && ys.every((v) => Math.abs(v - 34) < 1e-9),
        ase.map((x) => x.key).join(","));
      const wase = ser.filter((x) => x.ref.id === "patel2022").map((x) => x.method).sort().join(",");
      check("curve: WASE draws all five of its models", wase === "abs,bsa,bsar,ht,htr", wase);
      check("curve: sheet keeps WASE's height-based model", sheetSeries(registry, st, "sov", "ht", "patel2022").curve?.model.id === "sov-ht-41to65");
      check("curve: sheet on the weight axis uses WASE's BSA equation", sheetSeries(registry, st, "sov", "wt", "patel2022").curve?.model.id === "sov-fig-bsa-41to65");
      // Age axis: WASE's age groups join up into one line per method.
      const byAge = modelSeries(registry, st, "sov", "age").find((x) => x.key === "patel2022.htr");
      check("curve: WASE ÷ht spans every age group on the age axis", byAge.pts.filter(Boolean).length === byAge.pts.length, `${byAge.pts.filter(Boolean).length}/${byAge.pts.length}`);
      // Issue #11: weight sweep with height, age and sex held.
      const w = modelSeries(registry, st, "sov", "wt");
      const uln = (key, kg) => w.find((x) => x.key === key).pts.find((q) => q && q.x === kg).uln;
      const rise = (key) => uln(key, 120) - uln(key, 60);
      check("curve: weight axis, ASE ÷BSA upper limit rises with weight", rise("lang2015.bsar") > 4, rise("lang2015.bsar").toFixed(2));
      check("curve: weight axis, ASE absolute is flat", Math.abs(rise("lang2015.abs")) < 1e-9);
      check("curve: weight axis, Devereux height model is flat", Math.abs(rise("devereux2012.ht")) < 1e-9);
      check("curve: weight axis, Devereux BSA equation rises less than the ASE ratio", rise("devereux2012.bsa") > 0 && rise("devereux2012.bsa") < rise("lang2015.bsar"),
        `${rise("devereux2012.bsa").toFixed(2)} vs ${rise("lang2015.bsar").toFixed(2)}`);
      check("curve: weight axis, Mirea fades past BMI 30", (() => { const m = w.find((x) => x.ref.id === "mirea2013");
        return !m || (m.pts.find((q) => q && q.x === 80).extrap === false && m.pts.find((q) => q && q.x === 100).extrap === true); })());
      // Ranges: inside the human range, widened for the patient.
      const r1 = sweepRange("wt", st.patient);
      check("curve: weight range from BMI at the patient's height", r1.min < 60 && r1.max > 140, JSON.stringify(r1));
      const r2 = sweepRange("ht", { ...st.patient, height_cm: 210 });
      check("curve: height range widens to include the patient", r2.max >= 213, JSON.stringify(r2));
      check("curve: BMI markers at 175 cm", bmiMarks(175, [40, 160]).map((m) => Math.round(m.x)).join(",") === "57,77,92,107,123");
      // Quick looks and cr.
      check("curve: look ase = ASE only", ser.filter((x) => inLook("ase", x)).every((x) => x.ref.id === "lang2015"));
      check("curve: look ratio = ratios only", ser.filter((x) => inLook("ratio", x)).every((x) => x.method.endsWith("r")) && ser.some((x) => inLook("ratio", x)));
      check("curve: look ht = height-only models", ser.filter((x) => inLook("ht", x)).every((x) => x.method === "ht" || x.method === "htr"));
      check("curve: cr <ref> picks all its models", ser.filter((x) => crPicks(["patel2022"], x)).length === 5);
      check("curve: cr <ref>.<method> picks one", ser.filter((x) => crPicks(["patel2022.bsar"], x)).length === 1);
      const shown = new Set(["lang2015.bsar", "lang2015.abs", "patel2022.bsar"]);
      check("curve: crFor collapses a whole reference", crFor(ser, shown).join(",") === "lang2015,patel2022.bsar", crFor(ser, shown).join(","));
      check("curve: method codes", methodOf(get("yao2026", "sov-combined")[1]) === "htwt" && methodOf(get("campens2014", "sov-dubois")[1]) === "bsa");
    }
    // Explore-page view settings in the hash.
    {
      const e = decodeHash("#sex=f&age=55&ht=162&wt=110&sov=42&curve=wt&cl=uln&cr=devereux2012,lang2015,patel2022");
      check("hash: poster link decodes", e.errors.length === 0 && e.state.view.curve === "wt" && e.state.view.cl === "uln" && e.state.view.cr.join() === "devereux2012,lang2015,patel2022", JSON.stringify(e.errors));
      check("hash: explore defaults omitted", encodeHash(e.state) === "#sex=f&age=55&ht=162&wt=110&sov=42&curve=wt&cr=devereux2012,lang2015,patel2022", encodeHash(e.state));
      const f = decodeHash("#sex=m&site=aao&cl=both&look=ratio&cr=patel2022.bsar");
      check("hash: explore round trip", encodeHash(f.state) === "#sex=m&site=aao&cl=both&look=ratio&cr=patel2022.bsar" && f.state.view.site === "aao", encodeHash(f.state));
      const g = decodeHash("#sex=m&site=root&curve=bmi&cl=mean&look=best&cr=ok,Bad!,x.y.z");
      check("hash: bad explore values dropped and reported", g.errors.length === 6 && g.state.view.curve === "ht" && g.state.view.cr.join() === "ok", g.errors.join("; "));
      const r = decodeHash("#sex=m&ro=1");
      check("hash: ro=1 round trips; off by default", r.state.view.ro === true && encodeHash(r.state) === "#sex=m&ro=1" && decodeHash("#sex=m").state.view.ro === false);
      check("hash: bad ro reported", decodeHash("#ro=yes").errors.length === 1);
      check("hash: empty cr is kept (nothing picked)", encodeHash(decodeHash("#cr=").state) === "#cr=");
    }
    const sh = decodeHash("#sex=m&sel=sov.muraru2014");
    check("hash: selected reference round trip", sh.state.view.sel === "sov.muraru2014" && encodeHash(sh.state) === "#sex=m&sel=sov.muraru2014", encodeHash(sh.state));
    const sb = decodeHash("#sex=m&sel=root.x%20y");
    check("hash: bad selection dropped and reported", sb.state.view.sel === null && sb.errors.length === 1, JSON.stringify(sb));
    const [ref, model] = get("saura2017", "sov-ll-ed-ht");
    const p = { sex: "female", age: 70, height_cm: 155, weight_kg: 55 };
    const r = score(ref, model, p, 36);
    const one = buildReport([{ site: "sov", y_mm: 36, refs: [{ result: r, ref, model }] }], "mm");
    check("report: one reference", one.length === 1 && one[0] === "Sinus of Valsalva 36 mm: z = +2.56; 128% of predicted for sex and height (Saura 2017).", one[0]);
    // Issue #5: the site and measurement are named once, however many rows are ticked.
    const F = { sex: "female", age: 62, height_cm: 158, weight_kg: 60 };
    const [d, dm] = get("devereux2012", "sov-height");
    const refs = [{ result: score(d, dm, F, 38), ref: d, model: dm }, { result: score(ref, model, F, 38), ref, model }];
    const all = buildReport([{ site: "sov", y_mm: 38, refs, indexed: F }], "mm");
    check("report: site named once for two references and AHI/CSAH", all.length === 1 && all[0].match(/Sinus of Valsalva/g).length === 1 && all[0].match(/38 mm/g).length === 1 &&
      all[0].includes("(Devereux 2012). z = ") && all[0].includes("(Saura 2017). AHI") && all[0].endsWith(". AHI 2.41 cm/m, CSAH 7.2 cm2/m; below Desai 2026 risk thresholds (AHI 2.5, CSAH 9)."), all[0]);
    const off = { ...defaultReportChips(), ref: false };
    check("report: reference chip off drops the name for a single reference", buildReport([{ site: "sov", y_mm: 36, refs: [{ result: r, ref, model }] }], "mm", off)[0] === "Sinus of Valsalva 36 mm: z = +2.56; 128% of predicted for sex and height.");
    check("report: two references are always named", buildReport([{ site: "sov", y_mm: 38, refs }], "mm", off)[0].includes("(Devereux 2012)"));
    const [, db] = get("devereux2012", "sov-bsa");
    const same = buildReport([{ site: "sov", y_mm: 38, refs: [{ result: score(d, db, F, 38), ref: d, model: db }, refs[0]] }], "mm")[0];
    check("report: two models from one reference keep their model labels", same.includes(`(Devereux 2012, ${shortLabel(d, db)})`) && same.includes("(Devereux 2012, height model)"), same);
    check("report: author and year for every reference", registry.every((x) => /^[A-Z][a-z]+ \d{4}$/.test(authorYear(x))), registry.map(authorYear).join("; "));
    const full = { verdict: true, z: true, pct: false, limit: true, ref: false, thr: false };
    const cl = refClause(r, ref, model, "mm", full);
    check("report: verdict and limit chips", cl === `dilated; z = +2.56; upper limit of normal ${r.uln.toFixed(1)} mm`, cl);
    check("report: limit in cm", refClause(r, ref, model, "cm", { ...full, verdict: false, z: false }) === `upper limit of normal ${(r.uln / 10).toFixed(2)} cm`);
    const none = { verdict: false, z: false, pct: false, limit: false, ref: false, thr: true };
    check("report: every piece off leaves the measurement", buildReport([{ site: "sov", y_mm: 36, refs: [{ result: r, ref, model }] }], "mm", none)[0] === "Sinus of Valsalva 36 mm.");
    check("report: thresholds chip off", indexedReportLine("aao", 41, F, "mm", full) === "Ascending aorta 41 mm: AHI 2.59 cm/m, CSAH 8.4 cm2/m; above Desai 2026 AHI threshold, below CSAH.", indexedReportLine("aao", 41, F, "mm", full));
    const [dref, dmodel] = get("devereux2012", "sov-height");
    check("short label", shortLabel(dref, dmodel) === "height model", shortLabel(dref, dmodel));
  }

  // Thresholds (Desai 2026 definitions).
  {
    const near = (a, b, t = 0.01) => Math.abs(a - b) < t;
    const T = (id) => THRESHOLDS.find((t) => t.id === id);
    // Desai's cohort means: D 4.4 cm, height 1.76 m → AHI 2.50 cm/m, CSAH 8.64 cm²/m (paper: 2.53 ± 0.3, 8.8 ± 1)
    check("thresholds: AHI 44 mm / 176 cm = 2.50", near(indexValue("AHI", 44, 176), 2.5));
    check("thresholds: CSAH 44 mm / 176 cm = 8.64", near(indexValue("CSAH", 44, 176), 8.64));
    check("thresholds: AHI 2.5 at 175 cm = 43.75 mm", near(diameterAt(T("desai-ahi"), 175), 43.75));
    check("thresholds: CSAH 10 at 175 cm = 47.2 mm", near(diameterAt(T("gl-csah"), 175), 47.20, 0.01), diameterAt(T("gl-csah"), 175).toFixed(3));
    check("thresholds: round trip", near(indexValue("CSAH", diameterAt(T("desai-csah"), 160), 160), 9, 1e-9));
    // Crossovers quoted in the design notes: Desai pair 1.83 m; AHI 2.43 vs CSAH 10 at 2.16 m; AHI 3.21 vs CSAH 10 at 1.24 m
    check("thresholds: Desai crossover 183 cm", near(crossoverHeight(2.5, 9), 183.3, 0.1), crossoverHeight(2.5, 9).toFixed(1));
    check("thresholds: 2.43 vs 10 at 216 cm", near(crossoverHeight(2.43, 10), 215.6, 0.1), crossoverHeight(2.43, 10).toFixed(1));
    check("thresholds: 3.21 vs 10 at 124 cm", near(crossoverHeight(3.21, 10), 123.6, 0.1), crossoverHeight(3.21, 10).toFixed(1));
    check("thresholds: women-only and short-only rules", !appliesTo(T("desai-women"), { sex: "male", height_cm: 180 }) &&
      appliesTo(T("eacts-50"), { sex: "male", height_cm: 165 }) && !appliesTo(T("eacts-50"), { sex: "male", height_cm: 169 }));

    // Tavolinejad 2025 CMR upper normal (hand-calculated): man 55 y: 0.04×55 + 3.74 = 5.94 cm²/m;
    // at 1.78 m area 10.573 cm² → D = 2·√(10.573/π) = 36.69 mm. Woman 40 y: 0.0327×40 + 3.68 = 4.988;
    // at 1.60 m area 7.981 cm² → 31.88 mm.
    const cm = cmrThreshold({ sex: "male", age: 55, height_cm: 178 });
    const cf = cmrThreshold({ sex: "female", age: 40, height_cm: 160 });
    check("CMR normal: man 55 y = 5.94 cm²/m", near(cm.value, 5.94, 1e-9), cm.value);
    check("CMR normal: man 55 y, 178 cm = 36.69 mm", near(diameterAt(cm, 178), 36.69), diameterAt(cm, 178).toFixed(3));
    check("CMR normal: woman 40 y = 4.988 cm²/m", near(cf.value, 4.988, 1e-9), cf.value);
    check("CMR normal: woman 40 y, 160 cm = 31.88 mm", near(diameterAt(cf, 160), 31.88), diameterAt(cf, 160).toFixed(3));
    check("CMR normal: extrapolated outside 40–70 y", cmrThreshold({ sex: "male", age: 30, height_cm: 180 }).extrapolated &&
      !cm.extrapolated && cmrThreshold({ sex: "female", age: 75, height_cm: 160 }).extrapolated);
  }

  // Indexed report line (terse).
  {
    const F = { sex: "female", age: 62, height_cm: 158, weight_kg: 60 };
    const cases = [
      ["aao", 44, F, "mm", "Ascending aorta 44 mm: AHI 2.78 cm/m, CSAH 9.6 cm2/m; above Desai 2026 risk thresholds (AHI 2.5, CSAH 9)."],
      ["sov", 38, F, "mm", "Sinus of Valsalva 38 mm: AHI 2.41 cm/m, CSAH 7.2 cm2/m; below Desai 2026 risk thresholds (AHI 2.5, CSAH 9)."],
      ["aao", 41, F, "mm", "Ascending aorta 41 mm: AHI 2.59 cm/m, CSAH 8.4 cm2/m; above Desai 2026 AHI threshold (2.5), below CSAH (9)."],
      ["aao", 46, F, "mm", "Ascending aorta 46 mm: AHI 2.91 cm/m, CSAH 10.5 cm2/m; above Desai 2026 risk thresholds (AHI 2.5, CSAH 9); meets 2022 ACC/AHA CSAH >= 10 (IIa)."],
      ["aao", 44, { sex: "male", age: 60, height_cm: 190, weight_kg: 95 }, "cm", "Ascending aorta 4.4 cm: AHI 2.32 cm/m, CSAH 8.0 cm2/m; below Desai 2026 risk thresholds (AHI 2.5, CSAH 9)."],
    ];
    for (const [site, y, pt, u, want] of cases) {
      const got = indexedReportLine(site, y, pt, u);
      check(`report: indexed ${site} ${y} mm ${pt.height_cm} cm`, got === want, got);
    }
  }

  // Input checks.
  check("input: 3.8 mm flagged as cm", checkMeasurement("sov", 3.8, "mm").level === "cm?" && checkMeasurement("sov", 3.8, "mm").suggestion === 38);
  check("input: 3.8 cm is fine", checkMeasurement("sov", 3.8, "cm").level === "ok");
  check("input: 85 mm SoV unusual", checkMeasurement("sov", 85, "mm").level === "unusual");
  check("input: 36 mm SoV ok", checkMeasurement("sov", 36, "mm").level === "ok");

  // Body build: BMI categories, the obese banner cutoff, and BMI validity flags.
  check("bmi: 24.9 normal, no banner", bmiNote(24.9).label === "normal" && !bmiNote(24.9).obese);
  check("bmi: 30 obese, banner", bmiNote(30).label === "obese" && bmiNote(30).obese);
  check("bmi: 18.4 underweight, banner; 18.5 none", bmiNote(18.4).underweight && !bmiNote(18.5).underweight && !bmiNote(18.4).obese);
  check("bmi: 75 (231 lb entered as kg) asks for a units check", bmiNote(75.4).implausible && !bmiNote(34).implausible);
  {
    const obese = { sex: "male", age: 50, height_cm: 175, weight_kg: 105 };   // BMI 34.3
    const lean = { sex: "male", age: 50, height_cm: 175, weight_kg: 70 };     // BMI 22.9
    const flags = (id, p) => { const ref = registry.find((r) => r.id === id);
      return ref.models.filter((m) => m.status !== "suppressed").every((m) => score(ref, m, p, 35).extrapolated.includes("bmi")); };
    const none = (id, p) => { const ref = registry.find((r) => r.id === id);
      return ref.models.every((m) => !(score(ref, m, p, 35).extrapolated ?? []).includes("bmi")); };
    for (const id of ["mirea2013", "muraru2014", "yao2026"]) {
      check(`bmi: ${id} flags BMI 34`, flags(id, obese));
      check(`bmi: ${id} no flag at BMI 23`, none(id, lean));
    }
  }
  // ── Population view (population.html) ──
  {
    const tiny = { female: [[55, 162, 60], [55, 162, 110], [40, 170, 75]], male: [[50, 178, 85]] };
    const st = defaultState();
    const ppl = bodies(tiny, "female");
    check("pop: bodies carry BMI and DuBois BSA", ppl.length === 3 && Math.abs(ppl[1].bmi - 110 / 1.62 ** 2) < 1e-9 && ppl[0].bsa > 1.5 && ppl[0].bsa < 1.8);
    const sp = scorePopulation(registry, st, "sov", ppl);
    const has = (k) => sp.models.some((m) => m.key === k);
    check("pop: default pair applies at the sinuses", has(DEFAULT_A) && has(DEFAULT_B), sp.models.map((m) => m.key).join(","));
    // Each person's value is exactly what score() gives for that model.
    const ref = registry.find((r) => r.id === "lang2015");
    const m = applyChoices(modelsForSite(ref, ppl[1], "sov", convFromCode(st.conv.sov)), {}).find((x) => methodOf(x) === "bsar");
    check("pop: values match score()", Math.abs(sp.rows[1].vals[DEFAULT_A].uln - score(ref, m, ppl[1], null).uln) < 1e-12);
    const d = differences(sp.rows, DEFAULT_A, DEFAULT_B);
    check("pop: ASE ÷BSA minus height eq grows with weight at fixed height", d[1].d > d[0].d + 3, `${d[0].d.toFixed(2)} → ${d[1].d.toFixed(2)}`);
    const sm = summarize(sp.rows, DEFAULT_A, DEFAULT_B, 3);
    const want = 100 * d.filter((x) => x.d >= 3).length / d.length;
    check("pop: summary share matches the differences", Math.abs(sm.all.aHigher - want) < 1e-9 && sm.all.n === 3);
    check("pop: agree + A higher + B higher = 100%", Math.abs(sm.all.agree + sm.all.aHigher + sm.all.bHigher - 100) < 1e-9);
    check("pop: BMI classes", bmiClassOf(18.4) === 0 && bmiClassOf(18.5) === 1 && bmiClassOf(29.99) === 2 && bmiClassOf(40) === 5);
    check("pop: by-BMI shares add to 100", Math.abs(sm.byBmi.reduce((a, c) => a + (c.share ?? 0), 0) - 100) < 1e-9);
    const line = Array.from({ length: 20 }, (_, i) => ({ x: 150 + (i % 10), y: 0.2 * (150 + (i % 10)) }));
    check("pop: collapse spots flat, steps, a curve, and a real cloud",
      collapse(line.map((q) => ({ ...q, y: 34.8 })))?.kind === "flat" &&
      collapse(line.map((q, i) => ({ ...q, y: i % 3 ? 33 : 35 })))?.kind === "steps" &&
      collapse(line)?.kind === "curve" &&
      collapse(line.map((q, i) => ({ ...q, y: q.y + (i % 7) * 0.3 }))) === null);
    const groups = Array.from({ length: 90 }, (_, i) => ({ x: 150 + (i % 10), y: 0.2 * (150 + (i % 10)) + 2 * (i % 3) }));
    const c3 = collapse(groups);
    check("pop: collapse spots one line per age group", c3?.kind === "curves" && c3.n === 3, JSON.stringify(c3));
    check("pop: quantile", quantile([1, 2, 3, 4, 5], 0.5) === 3 && quantile([1, 2], 0.25) === 1.25);
    // Population-page view settings in the hash.
    const h = decodeHash("#pop=m&px=bmi&pv=diff&ma=patel2022.bsar&mb=patel2022.ht&thr=5&site=sov");
    check("hash: population settings round trip", h.errors.length === 0 && encodeHash(h.state) === "#site=sov&pop=m&px=bmi&pv=diff&ma=patel2022.bsar&mb=patel2022.ht&thr=5", encodeHash(h.state) + " " + h.errors.join(";"));
    const bad = decodeHash("#pop=x&px=shoe&pv=pie&ma=lang2015&thr=40");
    check("hash: bad population settings reported", bad.errors.length === 5 && bad.state.view.thr === 3 && bad.state.view.px === "wt", bad.errors.join("; "));
    check("hash: population age axis", decodeHash("#px=age").state.view.px === "age" && encodeHash(decodeHash("#px=age").state) === "#px=age");
    check("hash: population defaults omitted", encodeHash(decodeHash("#sex=f&px=wt&pv=lim&thr=3").state) === "#sex=f");
    // The real sample (Node runner passes it; the browser test page skips this).
    if (opts.sample) {
      const S = opts.sample;
      check("pop: sample has 1,500 per sex, 3 fields each", S.female.length === 1500 && S.male.length === 1500 && [...S.female, ...S.male].every((r) => r.length === 3 && r.every(Number.isFinite)));
      for (const sex of ["female", "male"]) {
        const P = bodies(S, sex);
        const all = scorePopulation(registry, st, "sov", P);
        const nan = all.rows.some((r) => Object.values(r.vals).some((v) => !Number.isFinite(v.uln) || !Number.isFinite(v.pred)));
        check(`pop: every ${sex} scores without NaN at the sinuses`, !nan);
        const s3 = summarize(all.rows, DEFAULT_A, DEFAULT_B, 3);
        check(`pop: default pair covers most ${sex}s`, s3.all.n > 1400, `${s3.all.n}`);
      }
    }
  }
  return results;
}
