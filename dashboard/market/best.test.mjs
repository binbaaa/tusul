// node --test market/best.test.mjs — the dashboard's JS inference of the 3 best models must match Python (spyfit.py).
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {rawFeatures} from "./inference.mjs";
import {bestProbabilities} from "./best.mjs";
const samples=JSON.parse(readFileSync(new URL("./best-fixture.json",import.meta.url)));
test("JS inference matches Python on every fixture day",()=>{
  for(const s of samples){
    for(const m of bestProbabilities(rawFeatures(s.bars))) assert.ok(Math.abs(m.up-s.expected[m.name])<1e-6,`${s.bars.at(-1)[0]} ${m.name}: JS ${m.up} vs Python ${s.expected[m.name]}`);
  }
});
