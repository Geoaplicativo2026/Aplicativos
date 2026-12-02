"""Compositagem best-fit por furo e por domínio.

Cada trecho contínuo de um mesmo domínio, com comprimento L, é dividido em
n = max(1, round(L / Lc)) compostos de comprimento L / n. O resíduo fica
distribuído igualmente entre os compostos, sem descarte de amostra e sem
compostos curtos com suporte diferente.
"""

import numpy as np
import pandas as pd


def _runs(f, t, dom, tol):
    """Índices [i0, i1) de trechos contínuos com o mesmo domínio."""
    runs = []
    i0 = 0
    for k in range(1, len(f)):
        if abs(f[k] - t[k - 1]) > tol or dom[k] != dom[k - 1]:
            runs.append((i0, k))
            i0 = k
    runs.append((i0, len(f)))
    return runs


def best_fit(df, hole, from_, to, x, y, z, variables, domain=None, length=1.0,
             min_coverage=0.5, tol=0.01):
    cols = [hole, from_, to, x, y, z] + list(variables) + ([domain] if domain else [])
    d = df[cols].copy()
    d = d[(d[to] - d[from_]) > 0].sort_values([hole, from_], kind="mergesort")
    out = []
    for h, g in d.groupby(hole, sort=False):
        f = g[from_].to_numpy(float)
        t = g[to].to_numpy(float)
        mid = (f + t) / 2.0
        X, Y, Z = (g[c].to_numpy(float) for c in (x, y, z))
        V = g[list(variables)].to_numpy(float)
        dom = g[domain].astype(str).to_numpy() if domain else np.array(["-"] * len(g))
        for i0, i1 in _runs(f, t, dom, tol):
            a, b = f[i0], t[i1 - 1]
            L = b - a
            n = max(1, int(round(L / length)))
            edges = np.linspace(a, b, n + 1)
            for k in range(n):
                c0, c1 = edges[k], edges[k + 1]
                ov = np.clip(np.minimum(t[i0:i1], c1) - np.maximum(f[i0:i1], c0), 0, None)
                rec = {"HOLEID": h, "FROM": c0, "TO": c1, "LENGTH": c1 - c0}
                cm = (c0 + c1) / 2.0
                seg_mid = mid[i0:i1]
                if len(seg_mid) == 1:
                    rec["X"], rec["Y"], rec["Z"] = X[i0], Y[i0], Z[i0]
                else:
                    rec["X"] = float(np.interp(cm, seg_mid, X[i0:i1]))
                    rec["Y"] = float(np.interp(cm, seg_mid, Y[i0:i1]))
                    rec["Z"] = float(np.interp(cm, seg_mid, Z[i0:i1]))
                for j, v in enumerate(variables):
                    vals = V[i0:i1, j]
                    ok = ~np.isnan(vals) & (ov > 0)
                    wlen = ov[ok].sum()
                    rec[v] = float((vals[ok] * ov[ok]).sum() / wlen) if wlen >= min_coverage * (c1 - c0) else np.nan
                rec["DOMAIN"] = dom[i0]
                out.append(rec)
    comp = pd.DataFrame(out)
    return comp


def metal_conservation(raw, comp, from_, to, variables):
    """Média ponderada por comprimento: amostras x compostos."""
    L = (raw[to] - raw[from_]).where(lambda s: s > 0)
    rows = []
    for v in variables:
        ok = L.notna() & raw[v].notna()
        m_raw = float((raw[v][ok] * L[ok]).sum() / L[ok].sum()) if ok.any() else np.nan
        okc = comp[v].notna()
        m_comp = float((comp[v][okc] * comp["LENGTH"][okc]).sum() / comp["LENGTH"][okc].sum()) if okc.any() else np.nan
        diff = 100.0 * (m_comp - m_raw) / m_raw if m_raw else np.nan
        rows.append({"variable": v, "mean_raw_lw": m_raw, "mean_comp_lw": m_comp, "diff_pct": diff})
    return rows
