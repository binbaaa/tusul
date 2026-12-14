import snapshot from "./models.json" with {type:"json"};
const mean = values => values.reduce((s,v)=>s+v,0)/values.length;
const logistic = value => 1/(1+Math.exp(-value));
const logit = p => Math.log(p/(1-p));

// The 16 features of the last bar, as plain doubles (market/best.mjs needs them unrounded).
export function rawFeatures(bars) {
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
export function featureVector(bars) {
  return rawFeatures(bars)?.map(Math.fround) ?? null;
}
function traverse(tree,values,boosted) {
  let node=tree[0];
  while(node.length>1){
    const [feature,cut,left,right]=node;
    const lower=boosted ? values[feature]<Math.fround(cut) : values[feature]<=cut;
    node=tree[lower?left:right];
  }
  return node[0];
}
export function forecast(series) {
  if(!series || series.id!=="SPY") return null;
  const bars=series.bars.filter(b=>b[0]<=series.lastComplete);
  const values=featureVector(bars);
  if (!values) return null;
  const models=snapshot.models.map(model=>{
    const boosted=typeof model.base==="number";
    const scores=model.trees.map(tree=>traverse(tree,values,boosted));
    const raw=boosted ? logistic(logit(model.base)+scores.reduce((a,b)=>a+b,0)) : mean(scores);
    const [mu,scale,weight,intercept]=model.calibration;
    const up=logistic((logit(Math.max(1e-6,Math.min(1-1e-6,raw)))-mu)/scale*weight+intercept);
    return {name:model.name,up,auc:model.auc};
  });
  return {symbol:"SPY", asOf:bars.at(-1)[0], horizon:5, models};
}
