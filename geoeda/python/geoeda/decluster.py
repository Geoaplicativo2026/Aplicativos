"""Desagrupamento (declustering) por células, no estilo do DECLUS do GSLIB.

As origens das células são deslocadas de forma determinística (k/n de célula),
o que torna o resultado reprodutível e igual ao do app web.
"""

import numpy as np


def cell_weights(x, y, z, size, noff=5, zratio=None):
    n = len(x)
    W = np.zeros(n)
    x0, y0, z0 = x.min(), y.min(), z.min()
    cz = size * zratio if zratio else None
    for k in range(noff):
        off = size * k / noff
        ix = np.floor((x - x0 + off) / size).astype(np.int64)
        iy = np.floor((y - y0 + off) / size).astype(np.int64)
        if cz:
            iz = np.floor((z - z0 + cz * k / noff) / cz).astype(np.int64)
        else:
            iz = np.zeros(n, dtype=np.int64)
        key = (ix * 1_000_003 + iy) * 1_000_003 + iz
        _, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
        w = 1.0 / cnt[inv]
        W += w * n / w.sum()
    return W / noff


def decluster(x, y, z, v, spacing, ncell=25, noff=5, zratio=None):
    x, y, z, v = (np.asarray(a, float) for a in (x, y, z, v))
    ok = ~np.isnan(v)
    xs, ys, zs, vs = x[ok], y[ok], z[ok], v[ok]
    naive = float(vs.mean())
    s = spacing if spacing and spacing > 0 else max(np.ptp(xs), np.ptp(ys)) / 20.0
    sizes = np.linspace(s / 4.0, 4.0 * s, ncell)
    means = []
    for c in sizes:
        w = cell_weights(xs, ys, zs, c, noff, zratio)
        means.append(float((w * vs).sum() / w.sum()))
    means = np.array(means)
    lo, hi = means.min(), means.max()
    spread = max(hi, naive) - min(lo, naive)
    if spread < 0.05 * float(vs.std()):
        # curva plana: sem preferência; usa a célula mais próxima do espaçamento nominal
        best = int(np.argmin(np.abs(sizes - s)))
        mode = "neutro"
    elif (naive - lo) >= (hi - naive):
        best = int(np.argmin(means))
        mode = "min"
    else:
        best = int(np.argmax(means))
        mode = "max"
    size = float(sizes[best])
    # Pesos para todas as amostras (inclusive as sem valor na variável de referência).
    w_all = cell_weights(x, y, z, size, noff, zratio)
    return {
        "sizes": sizes.tolist(), "means": means.tolist(), "naive": naive,
        "best_size": size, "declustered_mean": float(means[best]), "mode": mode,
        "at_edge": mode != "neutro" and best in (0, len(sizes) - 1),
        "diff_pct": 100.0 * (naive - means[best]) / means[best] if means[best] else np.nan,
        "weights": w_all,
    }
