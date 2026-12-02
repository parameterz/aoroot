# Changelog

All notable changes to aoroot.parameterz.com. The site version lives in
`lib/version.js` and appears in the results footer, the Copy for report line
and the About page citation. Each release is tagged `v<version>` in git.

Versioning follows [semantic versioning](https://semver.org/), read for a
clinical calculator:

- **Major:** a change that can move a patient's result for the same inputs
  (a changed default such as the BSA formula or an SD choice, a corrected
  coefficient, a model removed).
- **Minor:** something added that leaves existing results alone (a new
  reference, a new card or page, a new option that is off by default).
- **Patch:** fixes and wording that don't change any number.

Each reference also keeps its own history in its registry file
(`registry/*.js`); entries here name the reference version a release includes.

## [1.8.0] - 2026-12-01

### Added

- Page-view counting with GoatCounter (#24): cookie-free, live site only, script
  served from the site itself. Sends the page, its title, the referrer and
  screen width; never anything after the `#`, so never patient values. About
  page's Privacy section says what's counted.

No numbers change.

## [1.7.1] - 2026-11-30

### Fixed

- About page and README no longer say sex-only (absolute) values aren't shown;
  they have been, as the unadjusted comparison, since 1.4.0.
- About page and README describe the explore and population pages.

### Changed

- Docs brought up to date with the site: `docs/DESIGN.md` file map, explore and
  population sections (including the rationale for the 3 mm agreement
  threshold), a short note on the planned API, and the roadmap; README
  screenshot retaken.
- Removed two stray R session files from `analysis/` on `main`; `.gitignore`
  now keeps R session files out.

No numbers change.

## [1.7.0] - 2026-11-30

### Added

- Population page: **age** on the "Against" axis (`px=age`; issue #16), beside
  weight, BMI and height. Shows where sex-only (absolute) limits part ways with
  age-aware models: mostly in the young. Whole-year ages are spread by a fixed
  fraction of a year so they don't stack in stripes; NHANES records everyone 80
  or older as 80, and the chart says so. The patient's models sweep across age,
  and explore's link to this page keeps its age axis.

## [1.6.0] - 2026-11-30

### Added

- **Population page** (`population.html`): "The same references, a population
  perspective" (issue #14). About 3,000 US adults from NHANES 2021–2023 (1,500
  per sex, a sample drawn in proportion to the exam weights, so each dot stands
  for the same share of US adults), each scored by every model with the site's
  own engine, in the browser.
  - Pick two models (default: ASE 2015 ÷BSA vs Devereux 2012 height equation)
    and show both limits per person, or A − B with a threshold (1–5 mm).
  - Against weight, BMI or height; women or men; any site.
  - Summary under the chart: the share of adults whose two limits agree within
    the threshold, and whose limits differ by at least the threshold in each
    direction, overall and by BMI class.
  - With a patient: their two models (or A − B) drawn across the cloud, and their
    measured diameter.
  - "Read values on the chart" switch, as on explore: one person's body and
    limits under the pointer.
  - Hints when a cloud collapses onto lines because a model (or A − B) depends
    only on what's on the x-axis: absolute limits (one flat line, or one per
    age group), height-only models against height. Detected from the dots, so
    any future model that behaves this way is covered too.
  - Color means the role, not the reference: A orange, B blue, so any pair
    contrasts (validated for color-vision deficiency in both themes).
  - Every setting in the link (`site`, `pop`, `px`, `pv`, `ma`, `mb`, `thr`, `ro`).
- Explore: a "This patient among US adults" link to the population page.
- `data/nhanes_sample.json` (from `analysis/04_export_sample.R` on the
  `analysis` branch) and `js/popmodel.js` (scoring, no DOM; tested in Node,
  including a pass over the whole sample).

## [1.5.0] - 2026-11-29

### Added

- **Explore page** (`explore.html`): "the story behind the numbers". One site,
  one full-width chart of every model that applies to the patient, charted across
  height, age or **weight** with the rest of the patient held (issues #10, #11, #12).
  - One line per model, not per reference: color = reference, stroke = method
    (solid equation, dashed ratio, dotted no body size), labeled at the line end.
  - Lines: upper limit (default) · predicted · both.
  - Quick looks: ASE 2015 (default) · height only · uses age · equations ·
    ratios · everything; model chips grouped by reference fine-tune it.
  - Weight axis: BMI markers along the top at the patient's height.
  - Table under the chart: every shown model's predicted value and upper limit
    at the patient, and how many call the measurement above normal. It always
    shows the patient and never moves with the chart.
  - "Read values on the chart" switch (`ro=1`), off by default: while hovering
    or dragging, a crosshair, a dot on each line and a small box of values;
    gone on release, so a stray tap leaves nothing behind.
  - Every setting is in the link (`site`, `curve`, `cl`, `look`, `cr`, `ro`), so a
    link or poster QR code opens an exact chart. Copy link button.
  - Axis limits stay inside the adult human range (NHANES 1st–99th percentiles
    of height, and of BMI at the patient's height), widened to include the patient.
    Values: NHANES 2021–2023, exam-weighted (heights 145–177 cm women,
    156–192 cm men; BMI 17.5–54.2 women, 17.9–48.9 men).
- Details sheet: the reference's curve gains **vs weight** (its weight-using
  equation, else its ratio).

### Changed

- Results: the collapsed "Patient on the curve" card is replaced by a link to
  the explore page carrying the patient and site; with BMI ≥ 30 or < 18.5 it
  opens on the weight axis.
- Reference colors: a 9-color set, one per reference, checked for color-vision
  separation in light and dark themes (WASE, MATEAR and Yao no longer draw in
  black).

No result changes: every model's numbers are as in 1.4.0.

## [1.4.0] - 2026-11-20

### Added

- Absolute (sex-only) values, shown as the unadjusted comparison beside the
  references that account for body size: ASE/EACVI 2015 Table 14 (4 models,
  entry 0.4.2), WASE (9, entry 0.4.1, reviewed) and MATEAR (4, entry 0.3.1,
  reviewed). All marked
  caution with a "no body size" note. Results for every existing model are
  unchanged.
- Percent of predicted: a dotted `no body size` chip and an open outline for
  these rows, and a `no body size` filter chip.
- A call-out above the chart when the sex-only limits and the size-adjusted
  references disagree ("Within the unadjusted (sex-only) limits, but above the
  upper limit in 12 of 15 size-adjusted models").
- Patient on the curve: a flat, dotted line per unadjusted reference, with its
  own legend key (also in that reference's sheet).
- ASE/EACVI 2015 notes: the guideline never says what its ± values are; its
  source (Roman 1989, Table III) gives them as mean ± 1 SD, so the upper limit is
  mean + 1.96 SD, not mean + 1 SD. Roman's own upper limits agree to about 0.1 cm;
  Roman gave none for the proximal ascending aorta, because of its age dependence.
  A lineage note traces Table 14 through Hiratzka 2010 Table 4, which kept
  Roman's p-values (indexing removes the sex difference); Table 14 dropped them.
- ASE/EACVI 2015 cohort details filled in from its source, labelled "via Roman
  1989": 135 adults (68 men, 67 women), ages 20–74, one center, 1980s. Shown on
  the references page and in the reference's sheet. New optional registry field
  `population.via` for secondary data.
- No z-score for the sex-only rows (table, sheet and report text): one SD for
  everyone, whatever their size, implies a precision the method can't deliver.

### Changed

- The `fitted equations` filter no longer matches sex-only constants.
- Rows within a reference follow a fixed order, least to most adjustment:
  unadjusted, then simple ratios, then fitted equations; within each, fewer
  patient inputs first (so height-based before BSA-based). Some references'
  rows swap places (e.g. Devereux, WASE, Muraru and NORRE lead with height).
- The risk thresholds' band of upper limits spans the size-adjusted
  references only.

## [1.3.1] - 2026-11-16

### Added

- Licensing. Code under the GNU AGPL v3.0 or later (`LICENSE`); the reference
  registry, notes and page text under CC BY-NC-SA 4.0 (`LICENSE-DATA`);
  `LICENSING.md` explains what each covers. Commercial use, including
  reporting, PACS or EHR integration, needs a separate license: contact the
  author.
- About page: a License and reuse section. Every page footer carries a
  one-line license notice; every registry file carries a license header.

No numbers change.

## [1.3.0] - 2026-11-16

### Added

- Copy for report: chips choose which pieces each sentence carries (verdict,
  z-score, % predicted, normal limit, reference, risk thresholds). Choices
  are remembered in the browser as display settings; nothing you enter is
  stored.
- Copy for report: the text can be edited by hand before copying, with an
  "edited" marker and a Reset.

### Changed

- Copy for report names each site and its measurement once instead of on
  every line; ticked references and the AHI/CSAH line follow as clauses (#5).
  A site with more than one reference always names them. References are named
  by first author and year ("Saura 2017"). No numbers change.

## [1.2.1] - 2026-11-16

### Fixed

- Results page site headings keep the measurement and its unit on one line
  on narrow phones (was "Sinus of Valsalva 41" with "mm" wrapped below).
- Results page no longer jumps toward the top when you tick an SD option,
  use a filter, open "Patient on the curve" or toggle a curve series while
  scrolled down the page (#3).

## [1.2.0] - 2026-11-16

### Added

- BSA (DuBois) and BMI shown on the input form as you type, with the BMI
  category; a BMI below 13 or above 60 asks for a units check. BMI joins BSA
  in the results summary.
- Body-build banner on the results page when BMI is 30 or more (BSA-based
  references run low; rows marked BMI? come from cohorts that excluded
  obesity) or below 18.5 (BSA-based references run high and can overcall
  dilation), with a button to show only references using height. Display
  only; no numbers change.

### References

- Mirea 2013 0.3.2 and Muraru 2014 0.3.1: BMI ≤ 30 validity range on every
  model (both excluded obesity), so obese patients get the "outside study"
  flag and a BMI? chip. No values changed.
- Devereux 2012 0.4.1: note that the cohort was "nonobese" with no BMI
  cutoff stated, so no BMI range is checked. No values changed.

## [1.1.0] - 2026-11-15

### Changed

- Results page leads with the charts: percent of predicted, then patient on the
  curve (now collapsed by default), then risk thresholds (chart at the top of
  the card), then the comparison table. No numbers change.
- One-line input summary (measurements, sex, age, height, weight) stays at the
  top while scrolling; tapping it goes to Edit.

### Added

- Tap a percent-of-predicted row to open that reference in a bottom sheet:
  its predicted value, normal range, z and percent of predicted, its curve
  with the patient, and a link to its full table entry and "Why?" notes. Close
  with ✕, Esc, Back, a swipe down, or by tapping the row again. The selection
  is kept in the link (`sel=`).
- Print: collapsed curve cards print open; the sheet doesn't print.

## [1.0.0] - 2026-11-15

First release of the rebuilt site: adults only, static, on GitHub Pages at
aoroot.parameterz.com (replacing the old Google App Engine site).

### References

Nine references, every one reviewed against its paper by Dan Dyar, with
tests passing on the References page:

| Reference | Entry version |
| --- | --- |
| Devereux 2012 | 0.4.0 |
| Mirea 2013 | 0.3.1 |
| Campens 2014 | 0.2.0 |
| Muraru 2014 | 0.3.0 |
| ASE/EACVI 2015 (Lang), Table 14 | 0.3.0 |
| NORRE (Saura 2017) | 0.3.0 |
| WASE (Patel 2022) | 0.3.0 |
| MATEAR (Carrero 2025) | 0.2.0 |
| Yao 2026 (OMAM) | 0.3.0 |

- Absolute (sex-only) models are not shown (ASE/EACVI 2015 removed, WASE
  suppressed); the site scores against indexed and multivariable models.
- A reference is included only if it gives a normal range ("no range, no
  model").
- Devereux 2012 annulus models carry a caution; the height model offers a
  "consistency-corrected" SEE option alongside the published value.
- Muraru 2014 uses the site's z = 1.96 limit (the paper's own limit is
  explained in a note).

### Site

- Input form: age, sex, height, optional weight, and annulus, sinus, STJ and
  ascending aorta measurements, with a per-site measurement convention (ASE/EACVI
  2015 defaults) and mm/cm and in/lb switches.
- Results page, with inputs in the URL hash (values never reach a server;
  links are shareable): per-site comparison table with "Why?" notes; percent
  of predicted card with normalization chips and filters; patient on the curve
  card (height or age axis); risk thresholds card (AHI, CSAH, diameter, Desai
  2026 and guideline thresholds, Tavolinejad 2025 CMR upper normal on the
  ascending aorta).
- Copy for report: plain-text lines naming the reference, plus an AHI / CSAH
  line, ending with the site version.
- References page generated from the registry (equations, populations, sources,
  notes, live tests); About page with how to cite; custom 404 page and a stub
  for the legacy Devereux worksheet.
- Hand-drawn look after parameterz/OMAM-Aortic-Root: rough.js sketches with
  fixed seeds, self-hosted fonts, phone layouts, link-preview image and favicon.
