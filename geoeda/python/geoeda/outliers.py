"""Análise de valores extremos e corte de teores altos (top-cut)."""

import numpy as np

from .stats import quantile


def _br(v, nd=1):
    return f"{v:.{nd}f}".replace(".", ",")


def decile_analysis(x, w=None):
    """Análise de decis de Parrish (1997): % do metal por decil e no decil superior por percentil."""
    x = np.asarray(x, float)
    w = np.ones_like(x) if w is None else np.asarray(w, float)
    ok = ~np.isnan(x) & ~np.isnan(w)
    x, w = x[ok], w[ok]
    o = np.argsort(x, kind="mergesort")
    x, w = x[o], w[o]
    n = len(x)
    metal = x * w
    total = metal.sum()
    dec = []
    for k in range(10):
        a, b = int(round(k * n / 10)), int(round((k + 1) * n / 10))
        dec.append({"decile": k + 1, "min": float(x[a]) if b > a else np.nan,
                    "max": float(x[b - 1]) if b > a else np.nan,
                    "mean": float(metal[a:b].sum() / w[a:b].sum()) if b > a else np.nan,
                    "metal_pct": float(100 * metal[a:b].sum() / total) if total else np.nan})
    a0 = int(round(9 * n / 10))
    xt, mt, wt = x[a0:], metal[a0:], w[a0:]
    m = len(xt)
    pct = []
    for k in range(10):
        a, b = int(round(k * m / 10)), int(round((k + 1) * m / 10))
        pct.append({"percentile": 91 + k,
                    "metal_pct": float(100 * mt[a:b].sum() / total) if total and b > a else np.nan,
                    "max": float(xt[b - 1]) if b > a else np.nan})
    return dec, pct


def cap_effect(x, w, cap):
    x = np.asarray(x, float)
    w = np.ones_like(x) if w is None else np.asarray(w, float)
    ok = ~np.isnan(x)
    x, w = x[ok], w[ok]
    xc = np.minimum(x, cap)
    W = w.sum()
    m0 = (w * x).sum() / W
    m1 = (w * xc).sum() / W
    s0 = np.sqrt((w * (x - m0) ** 2).sum() / W)
    s1 = np.sqrt((w * (xc - m1) ** 2).sum() / W)
    return {
        "cap": float(cap),
        "n_capped": int((x > cap).sum()),
        "metal_loss_pct": float(100 * (m0 - m1) / m0) if m0 else np.nan,
        "mean_before": float(m0), "mean_after": float(m1),
        "cv_before": float(s0 / m0) if m0 else np.nan,
        "cv_after": float(s1 / m1) if m1 else np.nan,
    }


def analyse(x, w=None, cfg=None):
    """Diagnóstico de extremos de uma variável. Sugere corte quando os critérios de Parrish disparam."""
    cfg = cfg or {}
    x = np.asarray(x, float)
    if w is not None:
        w = np.asarray(w, float)
        ok = ~np.isnan(x) & ~np.isnan(w)
        x, w = x[ok], w[ok]
    else:
        x = x[~np.isnan(x)]
    if len(x) < 20:
        return None
    dec, pct = decile_analysis(x, w)
    pcts = cfg.get("cap_percentiles", [95.0, 97.5, 99.0, 99.5, 99.9])
    table = [dict(cap_effect(x, w, quantile(x, p / 100.0, w)), percentile=p) for p in pcts]
    m = float(np.average(x, weights=w)) if w is not None else float(x.mean())
    med = quantile(x, 0.5, w)
    skew_pos = m > med
    top_dec = dec[9]["metal_pct"]
    top_pct = pct[9]["metal_pct"]
    ratio = dec[9]["mean"] / dec[8]["mean"] if dec[8]["mean"] else np.nan
    reasons = []
    if top_dec > cfg.get("parrish_top_decile", 40.0):
        reasons.append(f"decil superior com {_br(top_dec)}% do metal")
    if top_pct > cfg.get("parrish_top_percentile", 10.0):
        reasons.append(f"percentil superior com {_br(top_pct)}% do metal")
    if ratio > cfg.get("parrish_ratio", 2.3):
        reasons.append(f"média do decil 10 igual a {_br(ratio, 2)} vezes a do decil 9")
    needs_cap = skew_pos and len(reasons) > 0
    suggestion = None
    if needs_cap:
        by_p = {t["percentile"]: t for t in table}
        cand = by_p.get(99.0) or table[-2]
        if cand["metal_loss_pct"] > 5.0 and 99.5 in by_p:
            cand = by_p[99.5]
        suggestion = cand
    return {"deciles": dec, "top_percentiles": pct, "cap_table": table, "skew_positive": bool(skew_pos),
            "needs_cap": bool(needs_cap), "reasons": reasons, "suggestion": suggestion}
