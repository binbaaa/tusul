"""spyfit.py-ийн шинэчилсэн хувилбар (ml/build_notebook.py үүсгэсэн; SPY_10_models.ipynb-тай ижил код).
Ажиллуулах: ml/ хавтаснаас  python spyfit.py"""
import numpy as np
import pandas as pd
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.svm import LinearSVC
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.ensemble import RandomForestClassifier, ExtraTreesClassifier, HistGradientBoostingClassifier
from sklearn.metrics import *
from xgboost import XGBClassifier
from lightgbm import LGBMClassifier
import json
from pathlib import Path
from threadpoolctl import threadpool_limits

raw = pd.read_csv('data/SPY.csv', parse_dates=['Date']).sort_values('Date').set_index('Date')
o, h, l, c, v = (raw[k] for k in ['Open', 'High', 'Low', 'Close', 'Volume'])
assert raw.index.is_unique and raw.notna().all().all()
assert (l <= raw[['Open', 'Close']].min(axis=1)).all() and (h >= raw[['Open', 'Close']].max(axis=1)).all()
print(len(raw), 'өдөр', raw.index.min().date(), raw.index.max().date())
print(raw.tail(3).to_string())

x = pd.DataFrame(index=c.index)
for n in [1, 5, 10, 20]:
    x[f'ret{n}'] = c.pct_change(n, fill_method=None)
x['body'] = c / o - 1
x['range'] = (h - l) / c
x['gap'] = o / c.shift() - 1
x['position'] = (c - l) / (h - l).replace(0, np.nan)
for n in [5, 20, 60]:
    x[f'ma{n}'] = c / c.rolling(n).mean() - 1
for n in [5, 20]:
    x[f'volatility{n}'] = x.ret1.rolling(n).std()
    x[f'volume{n}'] = v / v.rolling(n).mean()
x['volume_change'] = v.pct_change(fill_method=None)
features = list(x)
x['label_end'] = raw.index.to_series().shift(-6)
x['target'] = (o.shift(-6) > o.shift(-1)).astype(int)
x = x.replace([np.inf, -np.inf], np.nan).dropna()
print(len(features), features)

def block(start, end):
    return x[(x.index >= start) & (x.label_end < pd.Timestamp(end))]

def score(model, rows):
    if hasattr(model, 'decision_function'):
        return model.decision_function(rows[features]).reshape(-1, 1)
    p = model.predict_proba(rows[features])[:, 1].clip(1e-06, 1 - 1e-06)
    return np.log(p / (1 - p)).reshape(-1, 1)

def predict(model, tr, cal, ev):
    model.fit(tr[features], tr.target)
    mapper = make_pipeline(StandardScaler(), LogisticRegression(C=1))
    mapper.fit(score(model, cal), cal.target)
    return mapper.predict_proba(score(model, ev))[:, 1]

def metrics(y, p):
    pred = p >= 0.5
    return np.array([accuracy_score(y, pred), balanced_accuracy_score(y, pred), precision_score(y, pred, zero_division=0), recall_score(y, pred), recall_score(y, pred, pos_label=0), f1_score(y, pred), roc_auc_score(y, p), brier_score_loss(y, p), np.exp(-log_loss(y, p)), pred.mean()]) * 100

def scaled(m):
    return make_pipeline(StandardScaler(), m)

common=dict(n_estimators=200,random_state=42,n_jobs=2)
models={
 'Logistic Regression':[(f'C={a}',scaled(LogisticRegression(C=a,max_iter=2500))) for a in [.01,.3]],
 'LDA':[(f'shrinkage={a}',scaled(LinearDiscriminantAnalysis(solver='lsqr',shrinkage=a))) for a in ['auto',.4]],
 'GaussianNB':[(f'var_smoothing={a}',scaled(GaussianNB(var_smoothing=a))) for a in [1e-7,.01]],
 'Linear SVM':[(f'C={a}',scaled(LinearSVC(C=a,dual=False,max_iter=5000))) for a in [.001,.1]],
 'KNN':[(f'k={a}',scaled(KNeighborsClassifier(n_neighbors=a,n_jobs=2))) for a in [31,101]],
 'Random Forest':[(f'depth={a}, leaf={b}',RandomForestClassifier(**common,max_features=.7,max_depth=a,min_samples_leaf=b)) for a,b in [(3,60),(6,25)]],
 'Extra Trees':[(f'depth={a}, leaf={b}',ExtraTreesClassifier(**common,max_features=.8,max_depth=a,min_samples_leaf=b)) for a,b in [(4,60),(7,25)]],
 'HistGradientBoosting':[(f'leaves={a}, depth={b}',HistGradientBoostingClassifier(max_iter=200,learning_rate=.03,max_leaf_nodes=a,max_depth=b,min_samples_leaf=50,l2_regularization=10,early_stopping=False,random_state=42)) for a,b in [(4,2),(7,3)]],
 'XGBoost':[(f'depth={a}, child={b}',XGBClassifier(**common,max_depth=a,min_child_weight=b,learning_rate=.03,reg_lambda=10,subsample=.8,colsample_bytree=.8,tree_method='hist')) for a,b in [(2,30),(3,15)]],
 'LightGBM':[(f'leaves={a}, depth={b}',LGBMClassifier(**common,num_leaves=a,max_depth=b,min_child_samples=50,learning_rate=.03,reg_lambda=10,subsample=.8,subsample_freq=1,colsample_bytree=.8,verbosity=-1)) for a,b in [(4,2),(7,3)]]}

def blocks(a, b, c):
    return (block('1993', a), block(a, b), block(b, c))
folds = [blocks('2015', '2016', '2018'), blocks('2018', '2019', '2021')]
train, cal, val = blocks('2021', '2022', '2027')
for name, part in [('Сургалт',train),('Магадлал тохируулах',cal),('Харьцуулалт',val)]:
    print(name, len(part), part.index.min().date(), part.index.max().date())

rows = []
pars = []
pp = pd.DataFrame({'target': val.target})
with threadpool_limits(limits=2):
    for name, opts in models.items():
        losses = [np.mean([brier_score_loss(t.target, predict(model, r, s, t)) for r, s, t in folds]) for _, model in opts]
        j = np.argmin(losses)
        cfg, model = opts[j]
        p = predict(model, train, cal, val)
        pars.append([name, *[z[0] for z in opts], *np.array(losses) * 100, cfg])
        rows.append([name, *metrics(val.target, p)])
        pp[name] = p
    p = np.full(len(val), train.target.mean())
    rows.append(['Жишиг', *metrics(val.target, p)])
print(pd.DataFrame(pars, columns=['Model','A','B','Brier A × 100','Brier B × 100','Chosen']).round(3).to_string(index=False))

out = Path('results/spyfit'); out.mkdir(parents=True, exist_ok=True)
scores = pd.DataFrame(rows, columns=['Model', 'Acc', 'Bal', 'Prec', 'Up', 'Down', 'F1', 'AUC', 'Brier', 'GeoP', 'UpShare'])
scores.to_csv(out / 'scores.csv', index=False)
pp.to_csv(out / 'spy_predictions.csv')
pd.DataFrame(pars).to_csv(out / 'params.csv', index=False)
print(scores.round(3).to_string(index=False))
for t in [train, cal, val]:
    print(len(t), t.index.min(), t.index.max(), t.target.sum(), t.label_end.max())
print('classes', val.target.value_counts().to_dict())

base = scores.set_index('Model').loc['Жишиг']
ranked = scores[scores.Model != 'Жишиг'].sort_values('Brier')
best = ranked.iloc[0].Model
prediction = pp[best] >= 0.5
print('Brier-ээр шилдэг:', best, f"(Brier {ranked.iloc[0].Brier:.3f}, жишиг {base.Brier:.3f})")
print(best, 'зөв таасан:', (prediction == pp.target).sum(), '/', len(pp))
print('Өдөр бүр өснө гэсэн жишиг:', pp.target.sum(), '/', len(pp))
print('Жишгээс бага Brier алдаатай загвар:', ', '.join(ranked[ranked.Brier < base.Brier].Model) or 'алга')
print('AUC-ээр эрэмбэлбэл (зөвхөн мэдээлэл):', ', '.join(ranked.sort_values('AUC', ascending=False).Model[:3]))
