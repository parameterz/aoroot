# Licensing

Copyright © 2026 Dan Dyar. aoroot is licensed in two parts.

| What | License | File |
|---|---|---|
| **Code:** everything under `js/`, `lib/`, `css/`, `tests/`, the HTML pages, and build or helper scripts | [GNU Affero General Public License v3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html) (AGPL-3.0-or-later) | [`LICENSE`](LICENSE) |
| **Reference registry and written content:** everything under `registry/` (the curated reference entries, their notes, inclusion rules and change histories), the "Why?" and explanatory notes, page text, and images | [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-nc-sa/4.0/) (CC BY-NC-SA 4.0) | [`LICENSE-DATA`](LICENSE-DATA) |

Third-party parts keep their own licenses: rough.js (MIT, `vendor/LICENSE-roughjs.txt`), the GoatCounter counter script (ISC, header of `vendor/goatcounter-count.js`) and the self-hosted fonts (SIL Open Font License, `fonts/LICENSE-*.txt`). `data/nhanes_sample.json` is a sample of age, sex, height and weight from the CDC's NHANES 2021–2023 public-use files, which are in the public domain.

## What this means in practice

- **Clinicians, educators and researchers** may use the site, share it, and adapt the code or registry for non-commercial work, with attribution to aoroot and Dan Dyar, under the same licenses.
- **Anyone running a modified version of the code as a network service** must make their modified source available under the AGPL.
- **Commercial use**, including integration into reporting, PACS or EHR systems, or use in a product or paid service, needs a separate license. Please [get in touch](https://www.linkedin.com/in/dan-dyar-ma-acs-rdcs-ae-pe-fe-fase/); I'm happy to be consulted.

## What these licenses don't cover

The prediction equations, coefficients and normal ranges are published by the authors of each cited paper. The licenses here cover this project's code and its own work in selecting, checking, organizing, annotating and presenting those references, not the published findings themselves. Cite the original papers for the numbers you rely on.

aoroot is an educational and reference tool, provided without warranty (see the licenses for the full terms). It is not a medical device.
