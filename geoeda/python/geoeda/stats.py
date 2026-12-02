"""Estatística univariada e bivariada.

Convenções (iguais no app web):
- desvio padrão populacional (divide por n ou pela soma dos pesos);
- quantis sem peso pelo método linear (tipo 7, padrão do numpy);
- quantis com peso pela interpolação no ponto médio do peso acumulado;
- assimetria e curtose (excesso) por momentos centrais, sem correção de viés.
"""

import numpy as np


def quantile(x, q, w=None):
    x = np.asarray(x, float)
    if w is None:
        return float(np.quantile(x, q)) if len(x) else float("nan")
    w = np.asarray(w, float)
    o = np.argsort(x, kind="mergesort")
    xs, ws = x[o], w[o]
    cw = np.cumsum(ws)
    p = (cw - ws / 2.0) / cw[-1]
    return float(np.interp(q, p, xs))


def describe(x, w=None):
    x = np.asarray(x, float)
    ok = ~np.isnan(x)
    if w is not None:
        w = np.asarray(w, float)
        ok &= ~np.isnan(w) & (w > 0)
        w = w[ok]
    x = x[ok]
    n = len(x)
    if n == 0:
        return {"n": 0}
    if w is None:
        wn = np.ones(n)
    else:
        wn = w
    W = wn.sum()
    mean = float((wn * x).sum() / W)
    d = x - mean
    m2 = float((wn * d ** 2).sum() / W)
    m3 = float((wn * d ** 3).sum() / W)
    m4 = float((wn * d ** 4).sum() / W)
    std = m2 ** 0.5
    return {
        "n": n,
        "mean": mean,
        "std": std,
        "var": m2,
        "cv": std / mean if mean != 0 else float("nan"),
        "min": float(x.min()),
        "p10": quantile(x, 0.10, w),
        "q1": quantile(x, 0.25, w),
        "median": quantile(x, 0.50, w),
        "q3": quantile(x, 0.75, w),
        "p90": quantile(x, 0.90, w),
        "p95": quantile(x, 0.95, w),
        "p99": quantile(x, 0.99, w),
        "max": float(x.max()),
        "skew": m3 / m2 ** 1.5 if m2 > 0 else 0.0,
        "kurt": m4 / m2 ** 2 - 3.0 if m2 > 0 else 0.0,
    }


def correlation(df, variables, method="pearson"):
    sub = df[variables]
    if method == "spearman":
        sub = sub.rank()
    m = np.full((len(variables), len(variables)), np.nan)
    for i, a in enumerate(variables):
        for j, b in enumerate(variables):
            ok = sub[a].notna() & sub[b].notna()
            if ok.sum() > 2 and sub[a][ok].std() > 0 and sub[b][ok].std() > 0:
                m[i, j] = np.corrcoef(sub[a][ok], sub[b][ok])[0, 1]
    return m
