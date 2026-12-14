"""SPY-ийн өдрийн OHLCV-г Yahoo-оос 1993-аас өнөөдөр хүртэл татаж ml/data/SPY.csv-д бичнэ.

Хуучин upload/SPY.csv-тэй (1993–2020-04) давхцах хугацаанд таарч байгааг шалгаж, manifest.json-д
эх сурвалж, огноо, мөрийн тоо, SHA-256-г бичнэ. Ажиллуулах: python ml/fetch_spy.py
"""
import hashlib, json, time, warnings, urllib.request, datetime as dt
from pathlib import Path
import numpy as np, pandas as pd

warnings.filterwarnings("ignore", category=DeprecationWarning)
ROOT = Path(__file__).resolve().parent
URL = "https://query1.finance.yahoo.com/v8/finance/chart/SPY?period1=0&period2=9999999999&interval=1d&events=div%2Csplit&includeAdjustedClose=true"

def fetch():
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (compatible; TalbarMarket/1.0)", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        res = json.load(r)["chart"]["result"][0]
    q, adj = res["indicators"]["quote"][0], res["indicators"]["adjclose"][0]["adjclose"]
    # Yahoo-ийн огноо нь Нью-Йоркийн арилжааны өдөр (UTC-д шилжүүлэхэд нэг өдөр хойшилж болзошгүй тул gmtoffset-оор засна)
    off = res["meta"]["gmtoffset"]
    d = pd.DataFrame({"Date": [dt.datetime.utcfromtimestamp(t + off).date() for t in res["timestamp"]],
                      "Open": q["open"], "High": q["high"], "Low": q["low"], "Close": q["close"], "Adj Close": adj, "Volume": q["volume"]})
    d = d.dropna().drop_duplicates("Date", keep="last").sort_values("Date")
    # Өнөөдрийн арилжаа дуусаагүй бол тэр өдрийн мөрийг хаяна (хаалт эцэслээгүй).
    reg = res["meta"].get("currentTradingPeriod", {}).get("regular", {})
    if reg and reg["start"] <= time.time() < reg["end"]:
        d = d[d.Date < dt.datetime.utcfromtimestamp(reg["start"] + off).date()]
    return d

def check(d):
    assert d.Date.is_unique and d.notna().all().all(), "давхардсан огноо эсвэл хоосон утга"
    bad = (d.Low > d[["Open", "Close"]].min(axis=1) + 1e-6) | (d.High < d[["Open", "Close"]].max(axis=1) - 1e-6)
    return int(bad.sum())

if __name__ == "__main__":
    d = fetch()
    nbad = check(d)
    d = d[~((d.Low > d[["Open", "Close"]].min(axis=1) + 1e-6) | (d.High < d[["Open", "Close"]].max(axis=1) - 1e-6))]
    out = ROOT / "data" / "SPY.csv"
    d.to_csv(out, index=False)
    old = pd.read_csv(ROOT.parent / "upload" / "SPY.csv", parse_dates=["Date"])
    new = d.assign(Date=pd.to_datetime(d.Date))
    m = old.merge(new, on="Date", suffixes=("_old", "_new"))
    rel = {k: float(np.nanmax(np.abs(m[k + "_new"] / m[k + "_old"] - 1))) for k in ["Open", "High", "Low", "Close"]}
    manifest = {"source": "Yahoo Finance chart API (SPY, 1d, unadjusted OHLC)", "fetched_utc": dt.datetime.utcnow().isoformat(timespec="seconds") + "Z",
                "rows": len(d), "first": str(d.Date.iloc[0]), "last": str(d.Date.iloc[-1]), "dropped_bad_ohlc": nbad,
                "overlap_with_upload_csv": {"rows": len(m), "only_in_old": int(len(old) - len(m)), "max_rel_diff": rel},
                "sha256": hashlib.sha256(out.read_bytes()).hexdigest()}
    (ROOT / "data" / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(manifest, indent=1, ensure_ascii=False))
