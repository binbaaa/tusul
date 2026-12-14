// node --test market/inference.test.mjs — the dashboard's JS inference must match the Python models (ml/export_dashboard.py).
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {featureVector,probabilities} from "./inference.mjs";
const samples=JSON.parse(readFileSync(new URL("./inference-fixture.json",import.meta.url)));
test("JS inference matches Python on every fixture day",()=>{
  for(const s of samples){
    const got=probabilities(featureVector(s.bars));
    for(const m of got) assert.ok(Math.abs(m.up-s.expected[m.name])<1e-6,`${s.bars.at(-1)[0]} ${m.name}: JS ${m.up} vs Python ${s.expected[m.name]}`);
  }
});
