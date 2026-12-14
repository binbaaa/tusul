// The 3 best models of the new evaluation (spyfit.py at the repo root, results/final.json): KNN k=101,
// Extra Trees depth=4 leaf=60 and LightGBM leaves=4 depth=2 lr=0.1, each trained on all of 1993–2026-12-11.
// best-models.json was exported from those fitted models; best.test.mjs checks this code against Python to 1e-6.
// Same target as the 2020 models: is the open 5 trading days after tomorrow's open higher than tomorrow's open?
import snapshot from "./best-models.json" with {type:"json"};
import {rawFeatures} from "./inference.mjs";

const mean = values => values.reduce((s,v)=>s+v,0)/values.length;
const logistic = value => 1/(1+Math.exp(-value));
const logit = p => Math.log(p/(1-p));
const clip = p => Math.max(1e-6,Math.min(1-1e-6,p));

// Walk one exported tree. LightGBM splits on value <= cut; scikit-learn trees on float32(value) <= cut.
function traverse(tree,values) {
  let node=tree[0];
  while(node.length>1){
    const [feature,cut,left,right]=node;
    node=tree[values[feature]<=cut?left:right];
  }
  return node[0];
}
// Probability of "up" from one model before calibration (the Python model's predict_proba).
function rawUp(model,values) {
  if(model.kind==="knn"){
    const z=values.map((v,i)=>(v-model.mean[i])/model.scale[i]);
    const d=model.X.map((row,i)=>[row.reduce((s,v,j)=>s+(v-z[j])**2,0),i]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    return mean(d.slice(0,model.k).map(([,i])=>model.y[i]));
  }
  if(model.kind==="lgbm") return logistic(model.trees.reduce((s,t)=>s+traverse(t,values),0));
  const f32=values.map(Math.fround);
  return mean(model.trees.map(t=>traverse(t,f32)));
}
export function bestProbabilities(values) {
  return snapshot.models.map(model=>{
    const [mu,scale,weight,intercept]=model.calibration;
    const up=logistic((logit(clip(rawUp(model,values)))-mu)/scale*weight+intercept);
    return {name:model.name,config:model.config,up,auc:model.auc,beat:model.beat};
  });
}
export function bestForecast(series) {
  if(!series || series.id!=="SPY") return null;
  const bars=series.bars.filter(b=>b[0]<=series.lastComplete);
  const values=rawFeatures(bars);
  if(!values) return null;
  const models=bestProbabilities(values);
  const {baseline,rolling,trained_until}=snapshot.meta;
  return {asOf:bars.at(-1)[0], horizon:5, models, ensemble:mean(models.map(m=>m.up)), baseline, rolling, trainedUntil:trained_until};
}
