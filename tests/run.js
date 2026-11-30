// Node runner: `node tests/run.js` (or `npm test`). Exit code 1 on any failure.
import { readFileSync } from "node:fs";
import { runAll } from "./cases.js";

const sample = JSON.parse(readFileSync(new URL("../data/nhanes_sample.json", import.meta.url), "utf8"));
const results = runAll({ sample });
for (const r of results) console.log(`${r.pass ? "✓" : "✗"} ${r.name}${r.pass ? "" : `\n    ${r.detail}`}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
