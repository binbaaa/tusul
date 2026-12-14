"""ml/evaluate.py-ийн эцсийн сонголт (шилдэг 3)-ыг самбарын dashboard/market/models.json руу экспортолно.

Ажиллуулах (evaluate.py-ийн дараа):  python ml/export_dashboard.py
Бичнэ: dashboard/market/models.json (загвар, Platt калибровк, жишиг, үнэлгээний үр дүн)
       dashboard/market/inference-fixture.json (Python-ы таамаг; JS inference таарч буйг шалгах)
"""
import json, pickle
from pathlib import Path
import numpy as np, pandas as pd
import evaluate as E

ROOT = Path(__file__).resolve().parent
MARKET = ROOT.parent / "dashboard" / "market"

def sklearn_tree(est):
    t = est.tree_; nodes = []
    for i, left in enumerate(t.children_left):
        if left < 0: v = t.value[i, 0]; nodes.append([float(v[1] / v.sum())])
        else: nodes.append([int(t.feature[i]), float(t.threshold[i]), int(left), int(t.children_right[i])])
    return nodes

def lgbm_trees(model):
    out = []
    for info in model.booster_.dump_model()["tree_info"]:
        nodes = []
        def walk(n):
            i = len(nodes); nodes.append(None)
            if "leaf_value" in n: nodes[i] = [float(n["leaf_value"])]; return i
            assert n["decision_type"] == "<=", n["decision_type"]
            l = walk(n["left_child"]); r = walk(n["right_child"])
            nodes[i] = [int(n["split_feature"]), float(n["threshold"]), l, r]; return i
        walk(info["tree_structure"]); out.append(nodes)
    return out

def main():
    x, fx, feats, sha = E.load()
    fin = json.loads((ROOT / "results" / "final.json").read_text(encoding="utf-8"))
    assert fin["data_sha"] == sha, "final.json хуучин өгөгдлийнх — evaluate.py-г дахин ажиллуул"
    oof = pickle.loads((ROOT / "results" / f"oof_{sha}.pkl").read_bytes())
    hold = pd.read_csv(ROOT / "results" / "holdout.csv")
    roll = pd.read_csv(ROOT / "results" / "rolling_reselection.csv")
    cfgs = E.grid(); years = sorted(y for y in set(x.index.year) if y >= E.FIRST_TEST); last = years[-1]
    Y = {y: x[x.index.year == y].target.values for y in years}
    specs, fitted = [], []
    for f in fin["models"]:
        c = next(c for c in cfgs if c["model"] == f["model"] and c["params"] == f["params"] and c["window"] == f["window"])
        tr = x if c["win"] is None else x[x.index >= pd.Timestamp(f"{fx.index[-1].year + 1 - c['win']}-01-01")]
        m = c["make"](); m.fit(tr[feats], tr.target)
        prev = [last - 2, last - 1, last]
        cal, _ = E.platt(np.concatenate([oof[c["id"], q] for q in prev]), np.concatenate([Y[q] for q in prev]))
        sc, lr = cal[0], cal[-1]
        spec = dict(name=f["model"], config=f"{f['params']}, {f['window']}",
                    calibration=[float(sc.mean_[0]), float(sc.scale_[0]), float(lr.coef_[0, 0]), float(lr.intercept_[0])],
                    auc=100 * f["last5y_auc"], brier=f["last5y_brier"], beat=f["last5y_years_beat_b0"])
        if f["model"] == "Extra Trees" or f["model"] == "Random Forest":
            spec.update(kind="forest", trees=[sklearn_tree(t) for t in m.estimators_])
        elif f["model"] == "LightGBM":
            spec.update(kind="lgbm", trees=lgbm_trees(m))
        elif f["model"] == "KNN":
            s, knn = m[0], m[-1]
            spec.update(kind="knn", k=int(knn.n_neighbors), mean=s.mean_.tolist(), scale=s.scale_.tolist(),
                        X=np.round(knn._fit_X, 9).tolist(), y=tr.target.astype(int).tolist())
        else:
            raise SystemExit(f"{f['model']}-ийг самбарын JS inference хараахан дэмжихгүй")
        specs.append(spec); fitted.append((m, cal))
    r = hold[hold.model == "Шилдэг 3-ын дундаж"].iloc[0]
    meta = dict(source="ml/evaluate.py", data_last=fin["data_last"], trained_until=fin["models"][0]["trained_until"], rows=fin["rows"],
                baseline=fin["b0_p_up"], baseline_name="Түүхэн давтамж (B0)",
                rolling=dict(first=int(roll.year.min()), last=int(roll.year.max()), bss=float(1 - roll.brier.mean() / roll.b0_brier.mean()),
                             beat=int((roll.bss > 0).sum()), years=len(roll)),
                holdout=dict(first=2018, last=last, bss=float(r.bss), lo=float(r.bss_lo), hi=float(r.bss_hi)),
                beats_baseline=bool((hold[~hold.model.str.startswith("B")].bss_lo > 0).any()))
    (MARKET / "models.json").write_text(json.dumps(dict(features=feats, meta=meta, models=specs), separators=(",", ":")), encoding="utf-8")

    # Шалгах fixture: сүүлийн жилүүдийн өдрүүд дээр Python-ы магадлал ба тэр өдөр хүртэлх 70 баар.
    raw = pd.read_csv(ROOT / "data" / "SPY.csv", parse_dates=["Date"]).set_index("Date")
    samples = []
    for d in fx.index[-1500::97].append(fx.index[-1:]):
        bars = [[i.strftime("%Y-%m-%d"), *map(float, row)] for i, row in raw.loc[:d].tail(70)[["Open", "High", "Low", "Close", "Volume"]].iterrows()]
        exp = {}
        for spec, (m, cal) in zip(specs, fitted):
            s = E.raw_score(m, fx.loc[[d]], feats)
            exp[spec["name"]] = float(cal.predict_proba(np.asarray(s).reshape(-1, 1))[0, 1])
        samples.append(dict(bars=bars, expected=exp))
    (MARKET / "inference-fixture.json").write_text(json.dumps(samples), encoding="utf-8")
    print("models.json:", round((MARKET / "models.json").stat().st_size / 1e6, 2), "MB;", [s["name"] for s in specs], "сүүлийн таамаг", samples[-1]["expected"])

if __name__ == "__main__":
    main()
