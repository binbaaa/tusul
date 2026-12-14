"""Талбарын 10 загварыг walk-forward аргаар дахин үнэлж, олон тохиргоог харьцуулж, шилдгийг сонгоно.

Ажиллуулах:  python ml/fetch_spy.py  (өгөгдөл шинэчлэх)   дараа нь   python ml/evaluate.py
Үр дүн:      ml/results/*.csv, ml/results/final.json, ml/README.md (энэ скрипт бичнэ)

Зорилт, шинжүүд нь spyfit.py-тай яг ижил:  y_t = 1[Open_{t+6} > Open_{t+1}], шийдвэрийг t өдрийн хаалтаар гаргана.
"""
import json, time, hashlib, pickle, warnings
from pathlib import Path
import numpy as np, pandas as pd
from scipy import stats
from joblib import Parallel, delayed
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.svm import LinearSVC
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.ensemble import RandomForestClassifier, ExtraTreesClassifier, HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score, balanced_accuracy_score
from xgboost import XGBClassifier
from lightgbm import LGBMClassifier

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parent
OUT = ROOT / "results"
FIRST_TEST, DEV, HOLD = 2003, range(2006, 2018), None  # HOLD = 2018 .. сүүлийн жил
LOOKBACK = 5   # дахин сонголтод ашиглах өмнөх жилүүд
SEED = 42

# ---------------------------------------------------------------- өгөгдөл ба шинжүүд (spyfit.py-тай ижил)
def load(path=ROOT / "data" / "SPY.csv"):
    raw = pd.read_csv(path, parse_dates=["Date"]).sort_values("Date").set_index("Date")
    o, h, l, c, v = (raw[k] for k in ["Open", "High", "Low", "Close", "Volume"])
    assert raw.index.is_unique and raw.notna().all().all()
    f = pd.DataFrame(index=c.index)
    for n in [1, 5, 10, 20]: f[f"ret{n}"] = c.pct_change(n, fill_method=None)
    f["body"] = c / o - 1; f["range"] = (h - l) / c; f["gap"] = o / c.shift() - 1; f["position"] = (c - l) / (h - l).replace(0, np.nan)
    for n in [5, 20, 60]: f[f"ma{n}"] = c / c.rolling(n).mean() - 1
    for n in [5, 20]:
        f[f"volatility{n}"] = f.ret1.rolling(n).std(); f[f"volume{n}"] = v / v.rolling(n).mean()
    f["volume_change"] = v.pct_change(fill_method=None)
    feats = list(f)
    f = f.replace([np.inf, -np.inf], np.nan)
    x = f.copy()
    x["label_end"] = raw.index.to_series().shift(-6)
    x["target"] = (o.shift(-6) > o.shift(-1)).astype(int)
    x = x.dropna()
    return x, f.dropna(), feats, hashlib.sha256(Path(path).read_bytes()).hexdigest()[:16]

# ---------------------------------------------------------------- загварууд ба тохиргоонууд
def scaled(m): return make_pipeline(StandardScaler(), m)
def grid():
    g = {
     "Logistic Regression": [(f"C={a}", lambda a=a: scaled(LogisticRegression(C=a, max_iter=3000))) for a in [0.001, 0.01, 0.1, 1, 10]],
     "LDA": [(f"shrinkage={a}", lambda a=a: scaled(LinearDiscriminantAnalysis(solver="lsqr", shrinkage=a))) for a in ["auto", 0.1, 0.4, 0.8]],
     "GaussianNB": [(f"var_smoothing={a}", lambda a=a: scaled(GaussianNB(var_smoothing=a))) for a in [1e-9, 1e-4, 1e-2, 1e-1]],
     "Linear SVM": [(f"C={a}", lambda a=a: scaled(LinearSVC(C=a, dual=False, max_iter=5000))) for a in [1e-4, 1e-3, 1e-2, 0.1, 1]],
     "KNN": [(f"k={a}", lambda a=a: scaled(KNeighborsClassifier(n_neighbors=a))) for a in [15, 31, 61, 101, 201, 401]],
     "Random Forest": [(f"depth={a}, leaf={b}", lambda a=a, b=b: RandomForestClassifier(n_estimators=200, max_features=.7, max_depth=a, min_samples_leaf=b, random_state=SEED, n_jobs=1))
                       for a, b in [(3, 60), (3, 200), (6, 25), (6, 100), (10, 50), (None, 200)]],
     "Extra Trees": [(f"depth={a}, leaf={b}", lambda a=a, b=b: ExtraTreesClassifier(n_estimators=200, max_features=.8, max_depth=a, min_samples_leaf=b, random_state=SEED, n_jobs=1))
                     for a, b in [(4, 60), (4, 200), (7, 25), (7, 100), (12, 50), (None, 200)]],
     "HistGradientBoosting": [(f"leaves={a}, depth={b}, lr={r}", lambda a=a, b=b, r=r: HistGradientBoostingClassifier(max_iter=200, learning_rate=r, max_leaf_nodes=a, max_depth=b, min_samples_leaf=50, l2_regularization=10, early_stopping=False, random_state=SEED))
                              for a, b, r in [(4, 2, .03), (4, 2, .1), (7, 3, .03), (7, 3, .1), (15, 4, .03), (31, None, .03)]],
     "XGBoost": [(f"depth={a}, child={b}, lr={r}", lambda a=a, b=b, r=r: XGBClassifier(n_estimators=200, max_depth=a, min_child_weight=b, learning_rate=r, reg_lambda=10, subsample=.8, colsample_bytree=.8, tree_method="hist", random_state=SEED, n_jobs=1))
                 for a, b, r in [(2, 30, .03), (2, 30, .1), (3, 15, .03), (3, 60, .03), (5, 60, .03), (5, 15, .1)]],
     "LightGBM": [(f"leaves={a}, depth={b}, lr={r}", lambda a=a, b=b, r=r: LGBMClassifier(n_estimators=200, num_leaves=a, max_depth=b, min_child_samples=50, learning_rate=r, reg_lambda=10, subsample=.8, subsample_freq=1, colsample_bytree=.8, random_state=SEED, n_jobs=1, verbosity=-1))
                  for a, b, r in [(4, 2, .03), (4, 2, .1), (7, 3, .03), (7, 3, .1), (15, 4, .03), (31, -1, .03)]],
    }
    cfgs = []
    for model, opts in g.items():
        for label, make in opts:
            for win in [None, 10, 5]:  # бүх түүх, сүүлийн 10 жил, сүүлийн 5 жил
                cfgs.append(dict(id=len(cfgs), model=model, params=label, window="бүх түүх" if win is None else f"сүүлийн {win} жил", win=win, make=make))
    return cfgs

def train_rows(x, year, win):
    start = pd.Timestamp(f"{year}-01-01")
    m = x.label_end < start                      # purging: шошго нь тест жил эхлэхээс өмнө бүрэн мэдэгдсэн мөр л
    if win: m &= x.index >= pd.Timestamp(f"{year - win}-01-01")
    return x[m]

def raw_score(model, rows, feats):
    # spyfit.py-тай ижил: decision_function байвал түүнийг, үгүй бол магадлалын logit-ийг оноо болгоно.
    if hasattr(model, "decision_function"): return model.decision_function(rows[feats])
    p = model.predict_proba(rows[feats])[:, 1].clip(1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))

def fit_one(cfg, year, x, feats):
    tr, te = train_rows(x, year, cfg["win"]), x[x.index.year == year]
    if len(te) == 0: return cfg["id"], year, None
    m = cfg["make"]()
    m.fit(tr[feats], tr.target)
    return cfg["id"], year, raw_score(m, te, feats).astype(float)

# ---------------------------------------------------------------- хэмжүүрүүд
def brier(y, p): return float(np.mean((p - y) ** 2))
def logloss(y, p): p = np.clip(p, 1e-6, 1 - 1e-6); return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
def metrics(y, p, s=None, p0=None):
    y, p = np.asarray(y), np.asarray(p)
    r = dict(n=len(y), brier=brier(y, p), logloss=logloss(y, p),
             auc=float(roc_auc_score(y, p if s is None else s)) if 0 < y.mean() < 1 and np.ptp(p if s is None else s) > 0 else 0.5,
             acc=float(np.mean((p >= .5) == y)), bal_acc=float(balanced_accuracy_score(y, p >= .5)), up_share=float(np.mean(p >= .5)), up_rate=float(y.mean()))
    if p0 is not None: r["bss"] = 1 - r["brier"] / brier(y, p0)
    return r

def platt(s_hist, y_hist):
    m = make_pipeline(StandardScaler(), LogisticRegression(C=1)).fit(s_hist.reshape(-1, 1), y_hist)
    return m, float(m[-1].coef_[0, 0])

def block_bootstrap_bss(y, p, p0, B=2000, block=20, seed=SEED):
    rng = np.random.default_rng(seed); n = len(y); e1, e0 = (p - y) ** 2, (p0 - y) ** 2
    starts = rng.integers(0, n - block + 1, size=(B, int(np.ceil(n / block))))
    idx = (starts[:, :, None] + np.arange(block)).reshape(B, -1)[:, :n]
    bss = 1 - e1[idx].sum(1) / e0[idx].sum(1)
    return float(np.percentile(bss, 2.5)), float(np.percentile(bss, 97.5))

def dm_test(y, p, p0, h=5, lag=5):
    d = (p - y) ** 2 - (p0 - y) ** 2; n = len(d); dc = d - d.mean()
    v = dc @ dc / n + 2 * sum((1 - k / (lag + 1)) * (dc[k:] @ dc[:-k] / n) for k in range(1, lag + 1))
    t = d.mean() / np.sqrt(v / n) * np.sqrt((n + 1 - 2 * h + h * (h - 1) / n) / n)   # Harvey–Leybourne–Newbold засвар
    return float(t), float(2 * stats.t.sf(abs(t), n - 1))

def holm(ps):
    ps = np.asarray(ps); o = np.argsort(ps); adj = np.empty_like(ps); run = 0
    for i, j in enumerate(o): run = max(run, min(1, (len(ps) - i) * ps[j])); adj[j] = run
    return adj

# ---------------------------------------------------------------- гол үнэлгээ
def main():
    t0 = time.time(); OUT.mkdir(exist_ok=True)
    x, fx, feats, sha = load()
    years = sorted(y for y in set(x.index.year) if y >= FIRST_TEST)
    last = years[-1]; hold = [y for y in years if y >= 2018]
    cfgs = grid()
    cache = OUT / f"oof_{sha}.pkl"
    if cache.exists(): oof = pickle.loads(cache.read_bytes())
    else:
        jobs = [(c, y) for c in cfgs for y in years]
        print(f"{len(cfgs)} тохиргоо × {len(years)} жил = {len(jobs)} сургалт ...", flush=True)
        res = Parallel(n_jobs=-2, verbose=5)(delayed(fit_one)(c, y, x, feats) for c, y in jobs)
        oof = {(i, y): s for i, y, s in res}
        cache.write_bytes(pickle.dumps(oof))
    Y = {y: x[x.index.year == y].target.values for y in years}

    # Жишгүүд (baseline). B0 = сургалтын түүхэн өсөлтийн давтамж; B1 = тухайн мөчид мэдэгдэж байсан сүүлийн 250 шошгын давтамж;
    # B2 = ret5, ret20 хоёр шинжтэй logistic regression; B3 = 0.5.
    le = x.label_end.values; tgt = x.target.values; csum = np.concatenate([[0], np.cumsum(tgt)])
    base = {k: {} for k in ["B0 · түүхэн давтамж", "B1 · сүүлийн 250 өдөр", "B2 · momentum", "B3 · 0.5"]}
    for y in years:
        tr, te = train_rows(x, y, None), x[x.index.year == y]
        base["B0 · түүхэн давтамж"][y] = np.full(len(te), tr.target.mean())
        k = np.searchsorted(le, te.index.values, side="right")   # t өдрийн хаалтаар мэдэгдсэн шошгын тоо
        base["B1 · сүүлийн 250 өдөр"][y] = (csum[k] - csum[np.maximum(k - 250, 0)]) / np.maximum(np.minimum(k, 250), 1)
        mom = scaled(LogisticRegression(C=1)).fit(tr[["ret5", "ret20"]], tr.target)
        base["B2 · momentum"][y] = mom.predict_proba(te[["ret5", "ret20"]])[:, 1]
        base["B3 · 0.5"][y] = np.full(len(te), .5)
    B0 = base["B0 · түүхэн давтамж"]

    # Platt калибровк: тест жилийн өмнөх 3 жилийн walk-forward оноогоор (ирээдүй ашиглахгүй).
    P, slopes = {}, {}
    for c in cfgs:
        for y in years:
            prev = [q for q in range(y - 3, y) if (c["id"], q) in oof and oof[c["id"], q] is not None]
            if len(prev) < 2: continue
            m, b = platt(np.concatenate([oof[c["id"], q] for q in prev]), np.concatenate([Y[q] for q in prev]))
            P[c["id"], y] = m.predict_proba(oof[c["id"], y].reshape(-1, 1))[:, 1]; slopes[c["id"], y] = b
    eval_years = [y for y in years if y >= DEV.start]

    # 1) Тохиргоо × жил бүрийн хэмжүүр
    rows = []
    for c in cfgs:
        for y in eval_years:
            r = metrics(Y[y], P[c["id"], y], oof[c["id"], y], B0[y]); r.update(id=c["id"], model=c["model"], params=c["params"], window=c["window"], year=y, platt_slope=slopes[c["id"], y]); rows.append(r)
    for name, d in base.items():
        for y in eval_years:
            r = metrics(Y[y], d[y], None, B0[y]); r.update(id=-1, model=name, params="", window="", year=y, platt_slope=np.nan); rows.append(r)
    yearly = pd.DataFrame(rows); yearly.to_csv(OUT / "yearly_all_configs.csv", index=False)

    def pooled(pred, ys, raw=None):
        yy = np.concatenate([Y[q] for q in ys]); pp = np.concatenate([pred[q] for q in ys])
        ss = None if raw is None else np.concatenate([raw[q] for q in ys])
        return metrics(yy, pp, ss, np.concatenate([B0[q] for q in ys]))

    def summary(ys, tag):
        out = []
        for c in cfgs:
            pr = {q: P[c["id"], q] for q in ys}; rw = {q: oof[c["id"], q] for q in ys}
            r = pooled(pr, ys, rw); yr = yearly[(yearly.id == c["id"]) & yearly.year.isin(ys)]
            b0y = yearly[(yearly.model == "B0 · түүхэн давтамж") & yearly.year.isin(ys)].set_index("year").brier
            r.update(id=c["id"], model=c["model"], params=c["params"], window=c["window"],
                     years_beat_b0=int((yr.set_index("year").brier < b0y).sum()), worst_year_bss=float(yr.bss.min()),
                     neg_slope_share=float((yr.platt_slope < 0).mean()))
            out.append(r)
        s = pd.DataFrame(out)
        s["rank_in_model"] = s.groupby("model").brier.rank(method="first")
        s.to_csv(OUT / f"configs_{tag}.csv", index=False)
        return s

    dev_years = [y for y in eval_years if y in DEV]
    sdev = summary(dev_years, "dev")
    best = sdev[sdev.rank_in_model == 1].set_index("model")         # загвар бүрийн хөгжүүлэлтийн шилдэг тохиргоо

    # 2) Олон шалгуураар эрэмбэлэх (хөгжүүлэлтийн хугацаанд): Brier, log-loss, AUC, accuracy, жишгийг давсан жил, хамгийн муу жил
    crit = {"brier": True, "logloss": True, "auc": False, "acc": False, "years_beat_b0": False, "worst_year_bss": False}
    rk = pd.DataFrame({k: best[k].rank(ascending=asc) for k, asc in crit.items()})
    best["composite_rank"] = rk.mean(1); best = best.sort_values(["composite_rank", "brier"])
    top3 = list(best.index[:3])

    # 3) Он бүрийн эрэмбэ (загвар бүрийн хөгжүүлэлтийн шилдэг тохиргоо, бүх жил)
    by_year = pd.DataFrame({m: {y: yearly[(yearly.id == best.loc[m, "id"]) & (yearly.year == y)].brier.iloc[0] for y in eval_years} for m in best.index})
    for name in base: by_year[name] = yearly[yearly.model == name].set_index("year").brier.reindex(eval_years)
    rank_year = by_year.rank(axis=1).astype(int)
    rank_year.T.to_csv(OUT / "rank_by_year.csv"); by_year.T.to_csv(OUT / "brier_by_year.csv")

    # 4) Хөндөгдөөгүй шалгалт (2018–) — хөгжүүлэлтээр сонгосон тохиргоонууд
    def hold_eval(pred, raw=None):
        yy = np.concatenate([Y[q] for q in hold]); pp = np.concatenate([pred[q] for q in hold]); p0 = np.concatenate([B0[q] for q in hold])
        r = metrics(yy, pp, None if raw is None else np.concatenate([raw[q] for q in hold]), p0)
        r["bss_lo"], r["bss_hi"] = block_bootstrap_bss(yy, pp, p0); r["dm_t"], r["dm_p"] = dm_test(yy, pp, p0)
        return r
    H = []
    for m in best.index:
        i = best.loc[m, "id"]; r = hold_eval({q: P[i, q] for q in hold}, {q: oof[i, q] for q in hold}); r.update(model=m, params=best.loc[m, "params"], window=best.loc[m, "window"]); H.append(r)
    ens = {q: np.mean([P[best.loc[m, "id"], q] for m in top3], 0) for q in hold}
    r = hold_eval(ens); r.update(model="Шилдэг 3-ын дундаж", params=" + ".join(top3), window=""); H.append(r)
    for name, d in base.items():
        if name.startswith("B0"): continue
        r = hold_eval(d); r.update(model=name, params="", window=""); H.append(r)
    hold_df = pd.DataFrame(H); mask = ~hold_df.model.str.startswith("B")
    hold_df.loc[mask, "dm_p_holm"] = holm(hold_df.loc[mask, "dm_p"].values)
    hold_df.to_csv(OUT / "holdout.csv", index=False)

    # 5) Он бүр дахин сонгох (rolling reselection): Y жилд өмнөх 5 жилийн үр дүнгээр загвар бүрийн тохиргоог,
    #    дараа нь олон шалгуурын эрэмбээр шилдэг 3 загварыг сонгож, тэдний дундаж магадлалыг Y жилд хэрэглэнэ.
    def choose(prev):
        s = []
        for c in cfgs:
            if any((c["id"], q) not in P for q in prev): continue
            r = pooled({q: P[c["id"], q] for q in prev}, prev, {q: oof[c["id"], q] for q in prev})
            r["beat"] = sum(brier(Y[q], P[c["id"], q]) < brier(Y[q], B0[q]) for q in prev); r.update(id=c["id"], model=c["model"]); s.append(r)
        s = pd.DataFrame(s); b = s.loc[s.groupby("model").brier.idxmin()].set_index("model")
        b["score"] = pd.DataFrame({"brier": b.brier.rank(), "logloss": b.logloss.rank(), "auc": b.auc.rank(ascending=False), "acc": b.acc.rank(ascending=False), "beat": b.beat.rank(ascending=False)}).mean(1)
        return b.sort_values(["score", "brier"])
    roll_years = [y for y in eval_years if y - LOOKBACK >= 2005]
    R, picks = {}, []
    for y in roll_years:
        b = choose(list(range(y - LOOKBACK, y))); ids = list(b.id[:3])
        R[y] = np.mean([P[i, y] for i in ids], 0)
        picks.append(dict(year=y, **{f"#{k+1}": f"{b.index[k]} ({next(c for c in cfgs if c['id'] == ids[k])['params']}, {next(c for c in cfgs if c['id'] == ids[k])['window']})" for k in range(3)},
                          brier=brier(Y[y], R[y]), b0_brier=brier(Y[y], B0[y]), bss=1 - brier(Y[y], R[y]) / brier(Y[y], B0[y])))
    picks = pd.DataFrame(picks); picks.to_csv(OUT / "rolling_reselection.csv", index=False)
    roll_hold = hold_eval(R); roll_all = pooled(R, roll_years)

    # 6) Эцсийн сонголт: дээрх журмыг сүүлийн 5 жилд (шинэ өгөгдөл) хэрэглэж, бүх өгөгдлөөр дахин сургана.
    fin = choose(list(range(last - LOOKBACK + 1, last + 1)))
    final = []; latest = fx.index[-1]; xl = fx.loc[[latest], feats]
    for m in fin.index[:3]:
        c = next(c for c in cfgs if c["id"] == fin.loc[m, "id"])
        tr = x if c["win"] is None else x[x.index >= pd.Timestamp(f"{latest.year + 1 - c['win']}-01-01")]
        mdl = c["make"](); mdl.fit(tr[feats], tr.target)
        prev = [last - 2, last - 1, last]
        cal, slope = platt(np.concatenate([oof[c["id"], q] for q in prev]), np.concatenate([Y[q] for q in prev]))
        final.append(dict(model=m, params=c["params"], window=c["window"], trained_rows=len(tr), trained_until=str(tr.label_end.max().date()),
                          platt_slope=slope, p_up=float(cal.predict_proba(raw_score(mdl, xl, feats).reshape(-1, 1))[0, 1]),
                          last5y_brier=float(fin.loc[m, "brier"]), last5y_auc=float(fin.loc[m, "auc"]), last5y_years_beat_b0=int(fin.loc[m, "beat"])))
    k = np.searchsorted(le, latest.to_datetime64(), side="right")
    final_json = dict(data_sha=sha, rows=len(x), data_first=str(x.index[0].date()), data_last=str(fx.index[-1].date()), forecast_for=str(latest.date()),
                      models=final, ensemble_p_up=float(np.mean([f["p_up"] for f in final])),
                      b0_p_up=float(x.target.mean()), b1_p_up=float(tgt[max(k - 250, 0):k].mean()),
                      configs=len(cfgs), fits=len(oof), seconds=round(time.time() - t0))
    (OUT / "final.json").write_text(json.dumps(final_json, indent=1, ensure_ascii=False), encoding="utf-8")
    write_readme(cfgs, x, years, dev_years, hold, sdev, best, top3, by_year, rank_year, hold_df, picks, roll_hold, roll_all, roll_years, final_json, yearly)
    print(f"Дууслаа: {time.time() - t0:.0f} сек")

# ---------------------------------------------------------------- README (тоо бүр дээрх тооцооноос шууд)
def pct(v, d=1): return f"{100 * v:.{d}f}%"
def f4(v): return f"{v:.4f}"
def md(df):
    cols = list(df.columns); out = ["| " + " | ".join(map(str, cols)) + " |", "|" + "---|" * len(cols)]
    out += ["| " + " | ".join(map(str, r)) + " |" for r in df.astype(str).values]; return "\n".join(out)

def write_readme(cfgs, x, years, dev_years, hold, sdev, best, top3, by_year, rank_year, hold_df, picks, roll_hold, roll_all, roll_years, fj, yearly):
    nmod = best.shape[0]; b0dev = sdev.brier.iloc[0] / (1 - sdev.bss.iloc[0])
    beat_dev = int((sdev.bss > 0).sum())
    hb = hold_df[~hold_df.model.str.startswith("B")]
    L = []
    L.append("# Талбар · SPY загваруудын дахин үнэлгээ (walk-forward)\n")
    L.append(f"> Энэ файлыг `ml/evaluate.py` автоматаар бичдэг. Доорх тоо бүр тэр скриптийн тооцоо. Өгөгдөл: `ml/data/SPY.csv` "
             f"({fj['data_first']} – {fj['data_last']}, {len(x)} шошготой өдөр, SHA `{fj['data_sha']}`). "
             f"{len(cfgs)} тохиргоо × {len(years)} жил = {fj['fits']} сургалт.\n")
    L.append("## Товч дүгнэлт\n")
    hb_best = hb.sort_values("brier").iloc[0]
    L.append(f"- **Хөгжүүлэлтийн хугацаа ({dev_years[0]}–{dev_years[-1]})**: жишгээс (B0, түүхэн өсөлтийн давтамж) бага Brier алдаатай тохиргоо: **{beat_dev} / {len(cfgs)}**. "
             f"Жишгийн Brier {f4(b0dev)}.")
    L.append(f"- **Хөндөгдөөгүй шалгалт ({hold[0]}–{hold[-1]})**: хамгийн сайн нь {hb_best.model} — Brier {f4(hb_best.brier)}, BSS {pct(hb_best.bss)} "
             f"(95% интервал {pct(hb_best.bss_lo)} … {pct(hb_best.bss_hi)}). "
             + ("Аль ч загвар жишгийг статистикийн хувьд итгэлтэй давж чадаагүй." if not ((hb.bss_lo > 0).any()) else "Зарим загвар жишгийг итгэлтэй давсан (доорх хүснэгт)."))
    L.append(f"- **Он бүр дахин сонгох журам** (өмнөх {LOOKBACK} жилээр шилдэг 3-ыг сонгоод дараагийн жилд хэрэглэх): {roll_years[0]}–{roll_years[-1]} онд BSS {pct(roll_all['bss'])}, "
             f"хөндөгдөөгүй {hold[0]}–{hold[-1]} онд BSS {pct(roll_hold['bss'])} (95% интервал {pct(roll_hold['bss_lo'])} … {pct(roll_hold['bss_hi'])}).")
    L.append(f"- **Эрэмбэлэх чадвар (AUC)** хөндөгдөөгүй хугацаанд {pct(hb.auc.min())} – {pct(hb.auc.max())} хооронд; 50% нь санамсаргүй таамаг.")
    L.append("- Утга: эдгээр шинжүүдээр (өнгөрсөн үнэ, хэлбэлзэл, эзэлхүүн) SPY-ийн 5 өдрийн чиглэлийг «үргэлж түүхэн давтамжаар таамаглах»-аас найдвартай илүү таамаглаж чадахгүй байна. "
             "Энэ нь кодын алдаа биш — үр ашигтай зах зээлд хүлээгдэх шударга үр дүн.\n")

    L.append("## Арга зүй\n")
    L.append("- **Зорилт**: `y_t = 1[Open(t+6) > Open(t+1)]` — t өдрийн хаалтын дараа маргаашийн нээлтээр орж, 5 арилжааны өдрийн дараах нээлтээр гарвал өсөх үү. Шинжүүд spyfit.py-тай ижил 16 шинж.")
    L.append(f"- **Walk-forward**: тест жил Y бүрт загварыг зөвхөн шошго нь Y эхлэхээс өмнө бүрэн мэдэгдсэн мөрүүдээр сургана (purging — ирээдүйн өгөгдөл орохгүй). "
             f"Тест жилүүд {years[0]}–{years[-1]}, нийт {len(years)} удаа сургана. Сургалтын цонх 3 янз: **бүх түүх**, **сүүлийн 10 жил**, **сүүлийн 5 жил**.")
    L.append("- **Калибровк**: магадлалыг Platt аргаар тест жилийн өмнөх 3 жилийн walk-forward оноогоор тохируулна. AUC-г калибровкгүй түүхий оноогоор тооцно.")
    L.append(f"- **Хуваалт**: хөгжүүлэлт {dev_years[0]}–{dev_years[-1]} (тохиргоо, загвар сонгоход л ашиглана), хөндөгдөөгүй шалгалт {hold[0]}–{hold[-1]} (зөвхөн эцэст нь нэг удаа үнэлнэ).")
    L.append("- **Жишгүүд**: B0 = сургалтын түүхэн өсөлтийн давтамж (BSS-ийн суурь); B1 = тухайн өдөр мэдэгдэж байсан сүүлийн 250 шошгын давтамж; B2 = ret5, ret20 хоёр шинжтэй logistic regression; B3 = үргэлж 50%.")
    L.append("- **Хэмжүүр**: гол нь Brier алдаа (бага нь сайн), BSS = 1 − Brier/Brier(B0) (0-ээс их бол жишгээс сайн). Нэмэлтээр log-loss, AUC, accuracy, balanced accuracy.")
    L.append("- **Статистик**: BSS-ийн 95% интервал — moving-block bootstrap (блок 20 өдөр, 2000 удаа). Diebold–Mariano тест (Newey–West lag 5, HLN засвар), 10 загварт Holm засвар.\n")

    L.append("## Туршсан тохиргоонууд\n")
    g = pd.DataFrame(cfgs).groupby("model", sort=False).agg(params=("params", lambda s: "; ".join(dict.fromkeys(s))), n=("id", "size"))
    L.append(md(pd.DataFrame({"Загвар": g.index, "Тохиргоо (× 3 цонх)": g.params, "Нийт": g.n})) + "\n")

    L.append(f"## 1. Загвар бүрийн шилдэг тохиргоо (хөгжүүлэлт {dev_years[0]}–{dev_years[-1]})\n")
    L.append("Загвар бүрийн бүх тохиргооноос хөгжүүлэлтийн Brier хамгийн бага нь. Дараа нь 6 шалгуураар (Brier, log-loss, AUC, accuracy, жишгийг давсан жилийн тоо, хамгийн муу жилийн BSS) эрэмбэлж, дунджаар нь дахин сонгосон.\n")
    t = best.reset_index()
    L.append(md(pd.DataFrame({"Эрэмбэ": range(1, len(t) + 1), "Загвар": t.model, "Тохиргоо": t.params, "Цонх": t.window, "Brier": t.brier.map(f4), "BSS": t.bss.map(pct),
                              "Log-loss": t.logloss.map(f4), "AUC": t.auc.map(pct), "Acc": t.acc.map(pct), f"Давсан жил /{len(dev_years)}": t.years_beat_b0,
                              "Хамгийн муу жил BSS": t.worst_year_bss.map(pct), "Platt налуу < 0": t.neg_slope_share.map(pct), "Дундаж эрэмбэ": t.composite_rank.map(lambda v: f"{v:.2f}")})) + "\n")
    L.append(f"**Хөгжүүлэлтээр сонгогдсон шилдэг 3**: {', '.join(top3)}.\n")

    L.append("### Бүх тохиргооны шилдэг 15 (хөгжүүлэлтийн Brier-ээр)\n")
    t = sdev.sort_values("brier").head(15)
    L.append(md(pd.DataFrame({"Загвар": t.model, "Тохиргоо": t.params, "Цонх": t.window, "Brier": t.brier.map(f4), "BSS": t.bss.map(pct), "AUC": t.auc.map(pct), "Acc": t.acc.map(pct), "Давсан жил": t.years_beat_b0})) + "\n")
    L.append("### Сургалтын цонх тус бүрийн дундаж (бүх загвар, хөгжүүлэлт)\n")
    t = sdev.groupby("window").agg(brier=("brier", "mean"), bss=("bss", "mean"), auc=("auc", "mean"), best=("bss", "max"))
    L.append(md(pd.DataFrame({"Цонх": t.index, "Дундаж Brier": t.brier.map(f4), "Дундаж BSS": t.bss.map(pct), "Дундаж AUC": t.auc.map(pct), "Хамгийн сайн BSS": t.best.map(pct)})) + "\n")

    L.append("## 2. Он бүрийн эрэмбэ\n")
    L.append("Жил бүр загваруудыг (хөгжүүлэлтийн шилдэг тохиргоо) болон жишгүүдийг Brier-ээр эрэмбэлсэн. 1 = тэр жилдээ хамгийн бага алдаа.\n")
    t = rank_year.T.copy(); t.columns = [str(c) for c in t.columns]; t["Дундаж"] = rank_year.mean().round(2)
    t = t.sort_values("Дундаж"); t.insert(0, "Загвар", t.index)
    L.append(md(t) + "\n")
    L.append("### Жил бүрийн BSS (жишгээс хэр сайн, %)\n")
    b0 = by_year["B0 · түүхэн давтамж"]
    t = by_year.drop(columns=["B0 · түүхэн давтамж"]).apply(lambda c: 1 - c / b0).T
    t.columns = [str(c) for c in t.columns]; t = t.map(lambda v: f"{100 * v:+.1f}"); t.insert(0, "Загвар", t.index)
    L.append(md(t) + "\n")

    L.append(f"## 3. Хөндөгдөөгүй шалгалт ({hold[0]}–{hold[-1]})\n")
    L.append("Хөгжүүлэлтээр сонгосон тохиргоонуудыг энэ хугацаанд нэг л удаа үнэлсэн. BSS > 0 бол жишгээс сайн; интервалын доод хил 0-ээс дээш байвал итгэлтэй сайн.\n")
    t = hold_df.sort_values("brier")
    L.append(md(pd.DataFrame({"Загвар": t.model, "Тохиргоо": t.params, "Brier": t.brier.map(f4), "BSS": t.bss.map(pct), "95% интервал": [f"{pct(a)} … {pct(b)}" for a, b in zip(t.bss_lo, t.bss_hi)],
                              "AUC": t.auc.map(pct), "Acc": t.acc.map(pct), "Bal. acc": t.bal_acc.map(pct), "Өснө гэсэн хувь": t.up_share.map(pct),
                              "DM p": t.dm_p.map(lambda v: f"{v:.3f}"), "Holm p": t.dm_p_holm.map(lambda v: "" if pd.isna(v) else f"{v:.3f}")})) + "\n")
    L.append(f"Энэ хугацаанд бодит өсөлтийн давтамж {pct(hold_df.up_rate.iloc[0])}.\n")

    L.append(f"## 4. Он бүр дахин сонгох (өмнөх {LOOKBACK} жилээр)\n")
    L.append("Жил бүрийн эхэнд зөвхөн өмнөх 5 жилийн үр дүнг харж: загвар бүрийн хамгийн сайн тохиргоо (бүх 3 цонхоос) → 5 шалгуураар (Brier, log-loss, AUC, accuracy, давсан жил) эрэмбэлэх → шилдэг 3-ын дундаж магадлалыг тэр жилд хэрэглэх. Ирээдүйн мэдээлэл огт ашиглахгүй тул энэ нь бодит хэрэглээтэй хамгийн ойр үнэлгээ.\n")
    t = picks.copy(); t["brier"] = t.brier.map(f4); t["b0_brier"] = t.b0_brier.map(f4); t["bss"] = t.bss.map(pct)
    t.columns = ["Он", "#1", "#2", "#3", "Brier", "Жишиг Brier", "BSS"]
    L.append(md(t) + "\n")
    L.append(f"Нийт {roll_years[0]}–{roll_years[-1]}: Brier {f4(roll_all['brier'])}, BSS {pct(roll_all['bss'])}, AUC {pct(roll_all['auc'])}. "
             f"Жишгийг давсан жил: {int((picks.bss > 0).sum())}/{len(picks)}.\n")

    L.append(f"## 5. Эцсийн сонголт (шинэ өгөгдөл, {hold[-1] - LOOKBACK + 1}–{hold[-1]})\n")
    L.append(f"Дээрх журмыг сүүлийн {LOOKBACK} жилд хэрэглэж шилдэг 3-ыг сонгоод, бүх өгөгдлөөр (шошго {fj['models'][0]['trained_until']} хүртэл) дахин сургасан. "
             f"{fj['forecast_for']}-ний хаалтын дараах 5 өдрийн таамаг:\n")
    t = pd.DataFrame(fj["models"])
    L.append(md(pd.DataFrame({"Загвар": t.model, "Тохиргоо": t.params, "Цонх": t.window, "Сургасан мөр": t.trained_rows, "Сүүлийн 5 жилийн Brier": t.last5y_brier.map(f4),
                              "AUC": t.last5y_auc.map(pct), "Давсан жил /5": t.last5y_years_beat_b0, "Platt налуу": t.platt_slope.map(lambda v: f"{v:+.3f}"), "Өсөх магадлал": t.p_up.map(pct)})) + "\n")
    L.append(f"- Шилдэг 3-ын дундаж: **{pct(fj['ensemble_p_up'])}**. Жишиг B0 (түүхэн давтамж): **{pct(fj['b0_p_up'])}**, B1 (сүүлийн 250 өдөр): **{pct(fj['b1_p_up'])}**.")
    L.append("- Дээрх хэсгүүдэд харагдаж байгаагаар загварууд жишгийг найдвартай давж чадаагүй тул энэ магадлалыг арилжааны дохио гэж бүү ашигла.\n")
    sp = ROOT / "results" / "spyfit" / "scores.csv"
    if sp.exists():
        t = pd.read_csv(sp); b = t[t.Model == "Жишиг"].Brier.iloc[0]
        L.append("## 6. Хуучин spyfit.py / SPY_10_models.ipynb-ийн шинэчилсэн хувилбар\n")
        L.append("`ml/spyfit.py`, `ml/SPY_10_models.ipynb` (үүсгэгч: `ml/build_notebook.py`) нь анхны файлуудтай ижил код, 10 загвар, загвар бүрийн 2 тохиргоо. "
                 "Өгөгдлийг шинэчилж хугацааг урагшлуулсан: тохиргоо сонгох үе 2016–2017, 2019–2020; сургалт 2021 хүртэл; магадлал тохируулах 2021; харьцуулалт **2022–2026** "
                 "(хуучин нь 2014–2016). Гаралт `ml/results/spyfit/` (scores.csv, params.csv, spy_predictions.csv).\n")
        t = t.sort_values("Brier")
        L.append(md(pd.DataFrame({"Загвар": t.Model, "Brier ×100": t.Brier.map(lambda v: f"{v:.3f}"), "Жишгээс": t.Brier.map(lambda v: "—" if v == b else ("сайн" if v < b else "муу")),
                                  "AUC": t.AUC.map(lambda v: f"{v:.1f}%"), "Acc": t.Acc.map(lambda v: f"{v:.1f}%"), "Bal. acc": t.Bal.map(lambda v: f"{v:.1f}%"), "Өснө гэсэн хувь": t.UpShare.map(lambda v: f"{v:.1f}%")})) + "\n")
        L.append(f"2022–2026 онд жишгээс (Brier ×100 = {b:.3f}) бага алдаатай загвар: **{int((t.Brier < b).sum())} / {len(t) - 1}**. Бараг бүх загвар өдөр бүр «өснө» гэж хэлж байгаа тул accuracy нь жишигтэй ижил.\n")
    L.append("## Файлууд\n")
    L.append("- `ml/fetch_spy.py` — өгөгдөл татах, `ml/data/manifest.json` — эх сурвалж, мөрийн тоо, SHA-256")
    L.append("- `ml/evaluate.py` — энэ бүх үнэлгээ; `ml/results/yearly_all_configs.csv` — тохиргоо × жил бүрийн хэмжүүр; `configs_dev.csv`; `brier_by_year.csv`, `rank_by_year.csv`; `holdout.csv`; `rolling_reselection.csv`; `final.json`")
    L.append("- `ml/build_notebook.py` → `ml/SPY_10_models.ipynb`, `ml/spyfit.py`, `ml/results/spyfit/` — хуучин файлуудын шинэчилсэн хувилбар")
    L.append("- Үндсэн хавтасны анхны `spyfit.py`, `SPY_10_models.ipynb`, `results/` өөрчлөгдөөгүй (түүхэн лавлагаа).")
    (ROOT / "README.md").write_text("\n".join(L) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
