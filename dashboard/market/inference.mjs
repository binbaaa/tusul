import snapshot from "./models.json" with {type:"json"};
const mean = values => values.reduce((s,v)=>s+v,0)/values.length;
const logistic = value => 1/(1+Math.exp(-value));
const logit = p => Math.log(p/(1-p));

export function featureVector(bars) {
  if(bars.length < 60) return null;
  const [,open,high,low,close,volume]=bars.at(-1);
  const closes=bars.map(b=>b[4]);
  const volumes=bars.map(b=>b[5]);
  const pastClose = n => closes.at(-1-n);
  const ret = (value,previous) => value/previous-1;
  const stdReturn = n => {
    const window=closes.slice(-n-1);
    const returns=window.slice(1).map((x,i)=>ret(x,window[i]));
    const average=mean(returns);
    return Math.sqrt(returns.reduce((s,x)=>s+(x-average)**2,0)/(n-1));
  };
  const values=[
    ...[1,5,10,20].map(n=>ret(close,pastClose(n))),
    ret(close,open), (high-low)/close, ret(open,pastClose(1)), (close-low)/(high-low),
    ...[5,20,60].map(n=>ret(close,mean(closes.slice(-n)))),
    stdReturn(5),volume/mean(volumes.slice(-5)),stdReturn(20),volume/mean(volumes.slice(-20)),
    ret(volume,volumes.at(-2))
  ];
  return values.every(Number.isFinite) ? values : null;
}
function traverse(tree,values,strict) {
  let node=tree[0];
  while(node.length>1){
    const [feature,cut,left,right]=node;
    node=tree[(strict ? values[feature]<Math.fround(cut) : values[feature]<=cut)?left:right];
  }
  return node[0];
}
const clip = p => Math.max(1e-6,Math.min(1-1e-6,p));
// Probability of "up" from one exported model, before calibration (same as the Python model's predict_proba).
function rawUp(model,values) {
  if(model.kind==="knn"){
    const z=values.map((v,i)=>(v-model.mean[i])/model.scale[i]);
    const d=model.X.map((row,i)=>[row.reduce((s,v,j)=>s+(v-z[j])**2,0),i]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    return mean(d.slice(0,model.k).map(([,i])=>model.y[i]));
  }
  if(model.kind==="lgbm") return logistic(model.trees.reduce((s,t)=>s+traverse(t,values,false),0));
  if(typeof model.base==="number") return logistic(logit(model.base)+model.trees.reduce((s,t)=>s+traverse(t,values.map(Math.fround),true),0));
  return mean(model.trees.map(t=>traverse(t,values.map(Math.fround),false)));
}
export function probabilities(values) {
  return snapshot.models.map(model=>{
    const [mu,scale,weight,intercept]=model.calibration;
    const up=logistic((logit(clip(rawUp(model,values)))-mu)/scale*weight+intercept);
    return {name:model.name,up,auc:model.auc,brier:model.brier,beat:model.beat,config:model.config};
  });
}
export function forecast(series) {
  if(!series || series.id!=="SPY") return null;
  const bars=series.bars.filter(b=>b[0]<=series.lastComplete);
  const values=featureVector(bars);
  if (!values) return null;
  const meta=snapshot.meta??null;
  return {symbol:"SPY", asOf:bars.at(-1)[0], horizon:5, models:probabilities(values), baseline:meta?.baseline??null, evaluation:meta};
}
