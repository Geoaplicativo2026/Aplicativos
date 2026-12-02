"""Espaçamento entre furos, swath plots e análise de contatos."""

import numpy as np
from scipy.spatial import cKDTree


def hole_positions(df, hole, x, y, z):
    """Posição de cada furo em planta: média XY das amostras do furo."""
    g = df.groupby(hole)
    return g[[x, y]].mean(), g[z].max()


def spacing(df, hole, x, y, z):
    if not hole:
        pts = df[[x, y]].drop_duplicates().to_numpy(float)
    else:
        pos, _ = hole_positions(df, hole, x, y, z)
        pts = pos.to_numpy(float)
    if len(pts) < 3:
        return None
    tree = cKDTree(pts)
    d, _ = tree.query(pts, k=2)
    nn = d[:, 1]
    return {"n_holes": len(pts), "nn": nn, "median": float(np.median(nn)), "mean": float(nn.mean()),
            "p10": float(np.quantile(nn, 0.10)), "p90": float(np.quantile(nn, 0.90)),
            "min": float(nn.min()), "max": float(nn.max())}


def swath(coord, v, w=None, nslices=15, min_width=None):
    coord, v = np.asarray(coord, float), np.asarray(v, float)
    w = np.ones_like(v) if w is None else np.asarray(w, float)
    ok = ~np.isnan(v) & ~np.isnan(coord)
    coord, v, w = coord[ok], v[ok], w[ok]
    if len(v) < 10:
        return None
    lo, hi = coord.min(), coord.max()
    if hi <= lo:
        return None
    if min_width and (hi - lo) / nslices < min_width:
        nslices = max(3, int((hi - lo) // min_width))
    edges = np.linspace(lo, hi, nslices + 1)
    idx = np.clip(np.digitize(coord, edges) - 1, 0, nslices - 1)
    centers, naive, dec, cnt = [], [], [], []
    for k in range(nslices):
        m = idx == k
        centers.append(float((edges[k] + edges[k + 1]) / 2))
        cnt.append(int(m.sum()))
        enough = m.sum() >= 5
        naive.append(float(v[m].mean()) if enough else np.nan)
        dec.append(float((v[m] * w[m]).sum() / w[m].sum()) if enough else np.nan)
    c = np.array(centers)
    d = np.array(dec)
    n = np.array(cnt)
    good = ~np.isnan(d)
    trend = None
    if good.sum() >= 4:
        A = np.vstack([c[good], np.ones(good.sum())]).T
        coef, *_ = np.linalg.lstsq(A, d[good], rcond=None)
        pred = A @ coef
        ss_res = ((d[good] - pred) ** 2).sum()
        ss_tot = ((d[good] - d[good].mean()) ** 2).sum()
        r2 = 1 - ss_res / ss_tot if ss_tot > 0 else 0.0
        mean_all = float((v * w).sum() / w.sum())
        change = abs(coef[0]) * (c[good].max() - c[good].min())
        trend = {"slope": float(coef[0]), "r2": float(r2),
                 "change_pct": float(100 * change / abs(mean_all)) if mean_all else np.nan}
    return {"centers": centers, "naive": naive, "declustered": dec, "count": cnt, "trend": trend}


def contacts(df, hole, from_, to, domain, v, max_dist=20.0, binw=2.0, tol=0.01):
    """Perfil de teor em função da distância ao contato entre domínios, ao longo do furo.

    Distância negativa = lado do domínio A (antes do contato no sentido do furo),
    positiva = lado do domínio B. O par é ordenado (A < B em ordem alfabética) e as
    distâncias são espelhadas quando o furo atravessa de B para A.
    """
    d = df[[hole, from_, to, domain, v]].dropna(subset=[from_, to]).sort_values([hole, from_])
    acc = {}
    for h, g in d.groupby(hole, sort=False):
        f = g[from_].to_numpy(float)
        t = g[to].to_numpy(float)
        dom = g[domain].astype(str).to_numpy()
        val = g[v].to_numpy(float)
        mid = (f + t) / 2
        for k in range(1, len(f)):
            if dom[k] == dom[k - 1] or abs(f[k] - t[k - 1]) > tol:
                continue
            c = f[k]
            A, B = dom[k - 1], dom[k]
            pair = tuple(sorted((A, B)))
            sign = 1.0 if (A, B) == pair else -1.0
            # Lado anterior: segue para trás enquanto for o domínio A.
            j = k - 1
            while j >= 0 and dom[j] == A and c - mid[j] <= max_dist:
                if not np.isnan(val[j]):
                    acc.setdefault(pair, []).append((sign * -(c - mid[j]), val[j]))
                j -= 1
            j = k
            while j < len(f) and dom[j] == B and mid[j] - c <= max_dist:
                if not np.isnan(val[j]):
                    acc.setdefault(pair, []).append((sign * (mid[j] - c), val[j]))
                j += 1
    res = []
    edges = np.arange(-max_dist, max_dist + binw / 2, binw)
    for pair, lst in sorted(acc.items()):
        arr = np.array(lst)
        if len(arr) < 20:
            continue
        dist, vals = arr[:, 0], arr[:, 1]
        centers, means, counts = [], [], []
        for a, b in zip(edges[:-1], edges[1:]):
            m = (dist >= a) & (dist < b)
            centers.append(float((a + b) / 2))
            counts.append(int(m.sum()))
            means.append(float(vals[m].mean()) if m.sum() >= 3 else np.nan)

        def mean_in(a, b):
            m = (dist >= a) & (dist < b)
            return float(vals[m].mean()) if m.sum() >= 3 else np.nan

        near_a, near_b = mean_in(-2 * binw, 0), mean_in(0, 2 * binw)
        far_a, far_b = mean_in(-max_dist, -2 * binw), mean_in(2 * binw, max_dist)
        jump = abs(near_b - near_a)
        grad = (abs(near_a - far_a) + abs(far_b - near_b)) / 2
        if not (np.isfinite(jump) and np.isfinite(grad)):
            kind = "indefinido"
        else:
            kind = "abrupto" if jump > 2 * grad else "gradacional"
        res.append({"pair": list(pair), "n": int(len(arr)), "centers": centers, "means": means,
                    "counts": counts, "jump": jump, "gradient": grad, "kind": kind})
    return res
