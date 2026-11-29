"""Export the three highest validation-AUC classifiers from ../spyfit.py."""
import argparse
import json
import os
import runpy
import shutil
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

def sklearn_tree(estimator):
    tree = estimator.tree_
    nodes = []
    for i, left in enumerate(tree.children_left):
        if left < 0:
            counts = tree.value[i, 0]
            nodes.append([float(counts[1] / counts.sum())])
        else:
            nodes.append([int(tree.feature[i]), float(tree.threshold[i]), int(left), int(tree.children_right[i])])
    return nodes

def export(source, output, fixture):
    source = source.resolve()
    original = Path.cwd()
    with tempfile.TemporaryDirectory() as folder:
        temp = Path(folder)
        (temp / "upload").mkdir()
        shutil.copy2(source / "upload" / "SPY.csv", temp / "upload" / "SPY.csv")
        try:
            os.chdir(temp)
            g = runpy.run_path(str(source / "spyfit.py"))
        finally:
            os.chdir(original)
    # The original script leaves the selected estimators fitted on its training period.
    configs = {r[0]: r[-1] for r in g["pars"]}
    scores = g["scores"].set_index("Model")
    names = scores.loc[list(g["models"])].nlargest(3, "AUC").index.tolist()
    models = []
    check = {}
    cal, val = g["cal"], g["val"]
    for name in names:
        classifier = dict(g["models"][name])[configs[name]]
        scale, logistic = make_pipeline(StandardScaler(), LogisticRegression(C=1)).fit(
            g["score"](classifier, cal), cal.target).steps
        scaler, reg = scale[1], logistic[1]
        spec = dict(name=name, config=configs[name], auc=float(scores.at[name,"AUC"]),
                    calibration=[float(scaler.mean_[0]), float(scaler.scale_[0]),
                                 float(reg.coef_[0,0]), float(reg.intercept_[0])])
        if name == "XGBoost":
            learner = json.loads(classifier.get_booster().save_raw(raw_format="json"))["learner"]
            spec["base"] = float(learner["learner_model_param"]["base_score"])
            trees = []
            for t in learner["gradient_booster"]["model"]["trees"]:
                trees.append([[t["split_conditions"][i]] if left == -1 else
                              [t["split_indices"][i], t["split_conditions"][i], left, t["right_children"][i]]
                              for i, left in enumerate(t["left_children"])])
            spec["trees"] = trees
        else:
            spec["trees"] = [sklearn_tree(t) for t in classifier.estimators_]
        models.append(spec)
        check[name] = g["pp"][name]
        saved = source / "results" / "spy_predictions.csv"
        if saved.exists():
            assert np.allclose(pd.read_csv(saved)[name], check[name], atol=1e-6)
    output.write_text(json.dumps({"features":g["features"], "models":models}, separators=(",",":")), encoding="utf-8")
    if fixture:
        raw = g["raw"]
        samples = []
        for d in val.index[::101]:
            frame = raw.loc[:d].tail(70)
            bars = [[i.strftime("%Y-%m-%d"), *map(float, row)] for i,row in
                    frame[["Open","High","Low","Close","Volume"]].iterrows()]
            samples.append({"bars":bars,"expected":{name:float(vals[d]) for name,vals in check.items()}})
        fixture.write_text(json.dumps(samples),encoding="utf-8")

if __name__ == "__main__":
    p=argparse.ArgumentParser()
    p.add_argument("source",type=Path,help="Directory containing spyfit.py and upload/SPY.csv")
    p.add_argument("--fixture",type=Path)
    args=p.parse_args()
    export(args.source, Path(__file__).with_name("models.json"), args.fixture)

