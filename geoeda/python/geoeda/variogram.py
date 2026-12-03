"""Variogramas experimentais (down-hole, omnidirecional horizontal e direcionais) e ajuste preliminar.

O cálculo percorre todos os pares em blocos, sem guardar a lista de pares, igual ao
app web. O lag de cada par é k = floor(h / lag + 0,5).
"""

import math

import numpy as np


def sph(h, a):
    h = np.asarray(h, float)
    r = np.clip(h / a, 0, 1)
    return np.where(h >= a, 1.0, 1.5 * r - 0.5 * r ** 3)


def _accumulate(X, Y, Z, H, V, lag, nlags, lag_tol, azimuths, ang_tol, bandwidth, dip_tol,
                dh_lag, dh_nlags):
    """Retorna dict de séries -> arrays (npairs[nlag], sumh[nlag], sumsq[nvar, nlag])."""
    n, nv = V.shape
    series = ["DH", "OMNI"] + [f"AZ{int(a) if float(a).is_integer() else a}" for a in azimuths]
    nl = {"DH": dh_nlags}
    for s in series[1:]:
        nl[s] = nlags
    acc = {s: {"n": np.zeros(nl[s] + 1), "h": np.zeros(nl[s] + 1), "sq": np.zeros((nv, nl[s] + 1))}
           for s in series}
    hmax = lag * (nlags + 0.5)
    dhmax = dh_lag * (dh_nlags + 0.5)
    tan_dip = math.tan(math.radians(dip_tol))
    az_rad = [math.radians(a) for a in azimuths]
    cos_tol = math.cos(math.radians(ang_tol))

    def add(s, k, h, dv2, mask):
        if not mask.any():
            return
        kk = k[mask]
        a = acc[s]
        a["n"] += np.bincount(kk, minlength=len(a["n"]))[: len(a["n"])]
        a["h"] += np.bincount(kk, weights=h[mask], minlength=len(a["n"]))[: len(a["n"])]
        for j in range(nv):
            d = dv2[j][mask]
            good = ~np.isnan(d)
            a["sq"][j] += np.bincount(kk[good], weights=d[good], minlength=len(a["n"]))[: len(a["n"])]
            # pares com NaN não contam para essa variável: guardamos a contagem por variável
            if "nv" not in a:
                a["nv"] = np.zeros((nv, len(a["n"])))
            a["nv"][j] += np.bincount(kk[good], minlength=len(a["n"]))[: len(a["n"])]

    for i in range(n - 1):
        j = slice(i + 1, n)
        dx = X[j] - X[i]
        dy = Y[j] - Y[i]
        dz = Z[j] - Z[i]
        hh2 = dx * dx + dy * dy
        h = np.sqrt(hh2 + dz * dz)
        near = h <= max(hmax, dhmax)
        if not near.any():
            continue
        idx = np.nonzero(near)[0]
        dx, dy, dz, hh2, h = dx[idx], dy[idx], dz[idx], hh2[idx], h[idx]
        dv2 = [(V[i + 1:, jj][idx] - V[i, jj]) ** 2 for jj in range(nv)]
        same = H[i + 1:][idx] == H[i]
        # Down-hole
        k = np.floor(h / dh_lag + 0.5).astype(int)
        m = same & (k >= 1) & (k <= dh_nlags) & (np.abs(h - k * dh_lag) <= lag_tol * dh_lag)
        add("DH", np.clip(k, 0, dh_nlags), h, dv2, m)
        # Horizontais (todos os pares, inclusive do mesmo furo se forem quase horizontais)
        hh = np.sqrt(hh2)
        horiz = np.abs(dz) <= hh * tan_dip
        k = np.floor(hh / lag + 0.5).astype(int)
        ok = horiz & (k >= 1) & (k <= nlags) & (np.abs(hh - k * lag) <= lag_tol * lag)
        kc = np.clip(k, 0, nlags)
        add("OMNI", kc, hh, dv2, ok)
        for s, a in zip(series[2:], az_rad):
            ux, uy = math.sin(a), math.cos(a)
            proj = dx * ux + dy * uy
            perp = np.abs(dx * uy - dy * ux)
            cosang = np.abs(proj) / np.where(hh > 0, hh, 1)
            md = ok & (cosang >= cos_tol) & (perp <= bandwidth)
            add(s, kc, hh, dv2, md)
    return acc, series


def experimental(X, Y, Z, H, V, names, lag, nlags=12, lag_tol=0.5, azimuths=(0, 45, 90, 135),
                 ang_tol=22.5, bandwidth=None, dip_tol=10.0, dh_lag=1.0, dh_nlags=20):
    X, Y, Z = (np.asarray(a, float) for a in (X, Y, Z))
    H = np.asarray(H).astype(str)
    V = np.asarray(V, float)
    if V.ndim == 1:
        V = V[:, None]
    bandwidth = bandwidth or 2.0 * lag
    acc, series = _accumulate(X, Y, Z, H, V, lag, nlags, lag_tol, list(azimuths), ang_tol, bandwidth,
                              dip_tol, dh_lag, dh_nlags)
    out = {}
    for s in series:
        a = acc[s]
        nvp = a.get("nv", np.zeros((V.shape[1], len(a["n"]))))
        out[s] = {}
        for j, name in enumerate(names):
            npairs = nvp[j][1:]
            with np.errstate(invalid="ignore", divide="ignore"):
                gam = a["sq"][j][1:] / (2.0 * npairs)
                hm = a["h"][1:] / np.where(a["n"][1:] > 0, a["n"][1:], np.nan)
            keep = npairs > 0
            out[s][name] = {"h": hm[keep].tolist(), "gamma": gam[keep].tolist(), "npairs": npairs[keep].astype(int).tolist()}
    return out


def fit_spherical(h, g, n, nugget=None, amin=None, amax=None, ngrid=150):
    """Ajuste de 1 estrutura esférica + pepita por mínimos quadrados ponderados (peso = N/h).

    Para cada alcance da grade, pepita e patamar saem de um sistema linear 2x2
    (ou 1x1 com pepita fixa). Fica com o alcance de menor erro.
    """
    h, g, n = (np.asarray(a, float) for a in (h, g, n))
    ok = (n > 0) & np.isfinite(g) & (h > 0)
    h, g, n = h[ok], g[ok], n[ok]
    if len(h) < 3:
        return None
    w = n / h
    amin = amin or h.min() * 0.5
    amax = amax or h.max() * 1.5
    best = None
    for a in np.linspace(amin, amax, ngrid):
        s = sph(h, a)
        if nugget is None:
            a11, a12, a22 = w.sum(), (w * s).sum(), (w * s * s).sum()
            b1, b2 = (w * g).sum(), (w * s * g).sum()
            det = a11 * a22 - a12 * a12
            if abs(det) <= 1e-10 * a11 * a22:  # todos os lags no patamar: sistema degenerado
                continue
            c0 = (b1 * a22 - a12 * b2) / det
            c = (a11 * b2 - a12 * b1) / det
            if c0 < 0:
                c0 = 0.0
                c = b2 / a22
            if c < 0:
                c = 0.0
                c0 = b1 / a11
        else:
            c0 = nugget
            den = (w * s * s).sum()
            c = max(0.0, (w * s * (g - c0)).sum() / den) if den > 0 else 0.0
        err = float((w * (g - c0 - c * s) ** 2).sum())
        if best is None or err < best["wsse"] * (1 - 1e-9):
            best = {"nugget": float(c0), "sill": float(c), "range": float(a), "wsse": err}
    if best:
        tot = best["nugget"] + best["sill"]
        best["rel_nugget"] = best["nugget"] / tot if tot > 0 else float("nan")
    return best
