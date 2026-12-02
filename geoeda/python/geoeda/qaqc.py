"""Consistência do banco de dados de sondagem."""

import numpy as np
import pandas as pd

from .config import PHYSICAL_LIMITS


def missing_table(df, variables):
    n = len(df)
    rows = []
    for v in variables:
        miss = int(df[v].isna().sum())
        rows.append({"variable": v, "n": n, "missing": miss, "missing_pct": 100.0 * miss / n if n else 0.0})
    return rows


def duplicates(df, hole, from_):
    exact = df.duplicated(keep="first")
    key = None
    if hole and from_:
        key = df.duplicated(subset=[hole, from_], keep="first") & ~exact
    return {
        "exact": int(exact.sum()),
        "exact_idx": df.index[exact].tolist(),
        "same_from": int(key.sum()) if key is not None else 0,
        "same_from_idx": df.index[key].tolist() if key is not None else [],
    }


def intervals(df, hole, from_, to, tol=0.01):
    """FROM >= TO, sobreposições e lacunas por furo."""
    if not (hole and from_ and to):
        return None
    d = df[[hole, from_, to]].copy()
    d["_i"] = df.index
    invalid = d[d[to] - d[from_] <= 0]
    dv = d[d[to] - d[from_] > 0].sort_values([hole, from_, to], kind="mergesort")
    overlaps, gaps = [], []
    total_len = 0.0
    gap_len = 0.0
    for h, g in dv.groupby(hole, sort=False):
        f = g[from_].to_numpy(float)
        t = g[to].to_numpy(float)
        idx = g["_i"].to_numpy()
        total_len += float(t.max() - f.min())
        prev_to = t[0]
        for k in range(1, len(f)):
            if f[k] < prev_to - tol:
                overlaps.append({"hole": h, "from": float(f[k]), "prev_to": float(prev_to), "idx": int(idx[k])})
            elif f[k] > prev_to + tol:
                gaps.append({"hole": h, "from": float(prev_to), "to": float(f[k]), "length": float(f[k] - prev_to)})
                gap_len += float(f[k] - prev_to)
            prev_to = max(prev_to, t[k])
    return {
        "invalid": len(invalid),
        "invalid_idx": invalid["_i"].tolist(),
        "overlaps": len(overlaps),
        "overlap_list": overlaps,
        "gaps": len(gaps),
        "gap_list": gaps,
        "gap_length": gap_len,
        "gap_pct": 100.0 * gap_len / total_len if total_len > 0 else 0.0,
        "holes": int(dv[hole].nunique()),
        "drilled_length": total_len,
    }


def limits_for(v):
    key = v.upper()
    return PHYSICAL_LIMITS.get(key)


def ranges(df, variables, limits=None):
    rows = []
    flagged = set()
    for v in variables:
        lim = (limits or {}).get(v) or limits_for(v)
        if lim is None:
            continue
        lo, hi = lim
        col = df[v]
        bad = (col < lo) | (col > hi)
        flagged.update(df.index[bad].tolist())
        rows.append({"variable": v, "min_allowed": lo, "max_allowed": hi, "n_out": int(bad.sum()),
                     "values": col[bad].round(4).tolist()[:20]})
    return rows, sorted(flagged)


def closure(df, variables, factors, rng, domain=None):
    present = [v for v in variables if v.upper() in factors]
    up = [v.upper() for v in present]
    if not ("FE" in up and "SIO2" in up and len(present) >= 3):
        return None
    total = pd.Series(0.0, index=df.index)
    valid = pd.Series(True, index=df.index)
    for v in present:
        total = total + df[v].fillna(0) * factors[v.upper()]
        valid &= df[v].notna()
    total = total.where(valid)
    lo, hi = rng
    out = valid & ((total < lo) | (total > hi))
    nval = int(valid.sum())
    by_dom = {}
    if domain is not None and domain in df.columns:
        for d, idx in df.groupby(df[domain].astype(str)).groups.items():
            nv = int(valid.loc[idx].sum())
            if nv:
                by_dom[d] = {"n": nv, "pct_out": 100.0 * float(out.loc[idx].sum()) / nv,
                             "mean": float(total.loc[idx].mean())}
    return {
        "by_domain": by_dom,
        "variables": present,
        "n_valid": nval,
        "n_out": int(out.sum()),
        "pct_out": 100.0 * out.sum() / nval if nval else 0.0,
        "mean_total": float(total.mean()) if nval else float("nan"),
        "total": total,
        "out_idx": df.index[out].tolist(),
        "range": rng,
    }


def duplicate_coordinates(df, x, y, z, variables):
    if not (x and y and z):
        return {"n": 0}
    key = df[[x, y, z]].round(3)
    dup = key.duplicated(keep=False)
    if not dup.any():
        return {"n": 0}
    groups = df[dup].groupby([key[x], key[y], key[z]])
    conflicting = 0
    for _, g in groups:
        if any(g[v].nunique(dropna=True) > 1 for v in variables):
            conflicting += len(g)
    return {"n": int(dup.sum()), "conflicting": conflicting}


def sample_lengths(df, from_, to, variables):
    if not (from_ and to):
        return None
    L = (df[to] - df[from_]).where(lambda s: s > 0)
    Lr = L.round(2)
    mode = float(Lr.mode().iloc[0]) if Lr.notna().any() else float("nan")
    corr = {}
    for v in variables:
        ok = L.notna() & df[v].notna()
        if ok.sum() > 10 and L[ok].std() > 0 and df[v][ok].std() > 0:
            corr[v] = float(np.corrcoef(L[ok], df[v][ok])[0, 1])
    counts = Lr.value_counts().sort_index()
    return {
        "lengths": L,
        "n": int(L.notna().sum()),
        "min": float(L.min()), "max": float(L.max()), "mean": float(L.mean()),
        "median": float(L.median()), "mode": mode,
        "pct_mode": 100.0 * float((Lr == mode).sum()) / max(1, int(L.notna().sum())),
        "corr_length_grade": corr,
        "table": [{"length": float(k), "n": int(c)} for k, c in counts.items()][:40],
    }
