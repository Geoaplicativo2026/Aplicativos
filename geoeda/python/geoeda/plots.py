"""Figuras do relatório (matplotlib). Cada função devolve uma Figure."""

import math

import matplotlib.pyplot as plt
import numpy as np
from scipy.stats import norm

from .variogram import sph

NAVY = "#1B3A5C"
PALETTE = ["#1B3A5C", "#C8102E", "#2E8B57", "#E39B17", "#6A4C93", "#1F9BB5", "#8C564B", "#7F7F7F"]

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 9, "axes.titlesize": 10, "axes.titleweight": "bold",
    "axes.edgecolor": "#888", "axes.grid": True, "grid.color": "#e3e6ea", "grid.linewidth": 0.6,
    "axes.spines.top": False, "axes.spines.right": False, "figure.dpi": 110, "savefig.dpi": 160,
    "legend.frameon": False, "legend.fontsize": 8,
})


def dom_color(domains):
    return {d: PALETTE[i % len(PALETTE)] for i, d in enumerate(domains)}


def _grid(n, ncol=3, w=3.3, h=2.6):
    ncol = min(ncol, n)
    nrow = math.ceil(n / ncol)
    fig, axs = plt.subplots(nrow, ncol, figsize=(w * ncol, h * nrow), squeeze=False)
    for ax in axs.flat[n:]:
        ax.set_visible(False)
    return fig, axs.flat


def sample_lengths(eda):
    L = eda.results["lengths"]["lengths"].dropna()
    fig, ax = plt.subplots(figsize=(6.5, 2.8))
    bins = np.arange(0, min(L.max(), 10) + 0.25, 0.25)
    ax.hist(L.clip(upper=bins[-1]), bins=bins, color=NAVY, edgecolor="white")
    ax.axvline(eda.results["lengths"]["mode"], color="#C8102E", ls="--", lw=1.2, label="moda")
    ax.set_xlabel("Comprimento da amostra (m)")
    ax.set_ylabel("Amostras")
    ax.legend()
    fig.tight_layout()
    return fig


def histograms(eda, v):
    comp = eda.comp
    doms = eda.results["domains"]
    col = dom_color(doms)
    fig, axs = _grid(len(doms))
    for ax, d in zip(axs, doms):
        sub = comp[comp.DOMAIN == d]
        x, w = sub[v].to_numpy(float), sub["W"].to_numpy(float)
        ok = ~np.isnan(x)
        x, w = x[ok], w[ok]
        if len(x) < 2:
            ax.set_title(f"{d} (sem dados)")
            continue
        s = eda.results["stats"]["decl"][d][v]
        logx = s.get("skew", 0) > 1.5 and x.min() > 0
        bins = np.logspace(np.log10(x.min()), np.log10(x.max()), 30) if logx else 30
        ax.hist(x, bins=bins, weights=w / w.sum() * 100, color=col[d], alpha=0.85, edgecolor="white")
        if logx:
            ax.set_xscale("log")
        ax.axvline(s["mean"], color="k", lw=1, ls="--")
        ax.set_title(d)
        ax.set_xlabel(v + (" (log)" if logx else ""))
        ax.set_ylabel("% (desagrupado)")
        ax.text(0.98, 0.95, f"n={s['n']}\nméd={s['mean']:.3g}\nCV={s['cv']:.2f}", transform=ax.transAxes,
                ha="right", va="top", fontsize=7.5, bbox=dict(fc="white", ec="#ccc", lw=0.5))
    fig.tight_layout()
    return fig


def probability(eda, v):
    comp = eda.comp
    doms = eda.results["domains"]
    col = dom_color(doms)
    fig, ax = plt.subplots(figsize=(6.5, 3.6))
    positive = True
    for d in doms:
        x = np.sort(comp.loc[comp.DOMAIN == d, v].dropna().to_numpy(float))
        if len(x) < 5:
            continue
        positive &= x.min() > 0
        p = (np.arange(1, len(x) + 1) - 0.5) / len(x)
        ax.plot(x, norm.ppf(p), ".", ms=2.5, color=col[d], label=d)
    if positive:
        ax.set_xscale("log")
    ticks = [0.001, 0.01, 0.1, 0.5, 0.9, 0.99, 0.999]
    ax.set_yticks(norm.ppf(ticks))
    ax.set_yticklabels([f"{t * 100:g}" for t in ticks])
    ax.set_ylabel("Probabilidade acumulada (%)")
    ax.set_xlabel(v + (" (escala log)" if positive else ""))
    ax.legend(markerscale=4)
    fig.tight_layout()
    return fig


def boxplots(eda):
    comp = eda.comp
    doms = eda.results["domains"]
    col = dom_color(doms)
    fig, axs = _grid(len(eda.variables), ncol=3, w=3.3, h=2.7)
    for ax, v in zip(axs, eda.variables):
        data = [comp.loc[comp.DOMAIN == d, v].dropna().to_numpy(float) for d in doms]
        bp = ax.boxplot(data, patch_artist=True, showfliers=True, widths=0.6,
                        flierprops=dict(marker=".", ms=2, alpha=0.4))
        for patch, d in zip(bp["boxes"], doms):
            patch.set_facecolor(col[d])
            patch.set_alpha(0.8)
        ax.set_xticks(range(1, len(doms) + 1))
        ax.set_xticklabels(doms, rotation=30, ha="right", fontsize=7.5)
        ax.set_title(v)
    fig.tight_layout()
    return fig


def correlation(eda, method="pearson"):
    m = np.array(eda.results["corr"][method], float)
    v = eda.variables
    fig, ax = plt.subplots(figsize=(1 + 0.75 * len(v), 0.8 + 0.65 * len(v)))
    im = ax.imshow(m, cmap="RdBu_r", vmin=-1, vmax=1)
    ax.set_xticks(range(len(v)))
    ax.set_xticklabels(v, rotation=45, ha="right")
    ax.set_yticks(range(len(v)))
    ax.set_yticklabels(v)
    ax.grid(False)
    for i in range(len(v)):
        for j in range(len(v)):
            if np.isfinite(m[i, j]):
                ax.text(j, i, f"{m[i, j]:.2f}", ha="center", va="center", fontsize=7.5,
                        color="white" if abs(m[i, j]) > 0.6 else "black")
    fig.colorbar(im, ax=ax, shrink=0.8)
    ax.set_title("Pearson" if method == "pearson" else "Spearman")
    fig.tight_layout()
    return fig


def scatter_primary(eda):
    comp = eda.comp
    doms = eda.results["domains"]
    col = dom_color(doms)
    others = [v for v in eda.variables if v != eda.primary]
    fig, axs = _grid(len(others), ncol=3, w=3.3, h=2.7)
    for ax, v in zip(axs, others):
        for d in doms:
            s = comp[comp.DOMAIN == d]
            ax.plot(s[eda.primary], s[v], ".", ms=1.6, alpha=0.5, color=col[d], label=d)
        ax.set_xlabel(eda.primary)
        ax.set_ylabel(v)
    axs[0].legend(markerscale=5, loc="best")
    fig.tight_layout()
    return fig


def location(eda):
    comp = eda.comp
    v = eda.primary
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(10, 4), gridspec_kw={"width_ratios": [1.2, 1]})
    g = comp.groupby("HOLEID").agg(X=("X", "mean"), Y=("Y", "mean"), V=(v, "mean"))
    sc = a1.scatter(g.X, g.Y, c=g.V, s=14, cmap="viridis", edgecolor="none")
    a1.set_aspect("equal", adjustable="datalim")
    a1.set_title(f"Planta: média de {v} por furo")
    a1.set_xlabel("X")
    a1.set_ylabel("Y")
    a1.ticklabel_format(useOffset=False, style="plain")
    fig.colorbar(sc, ax=a1, shrink=0.8)
    sc2 = a2.scatter(comp.X, comp.Z, c=comp[v], s=3, cmap="viridis", edgecolor="none")
    a2.set_title(f"Projeção X-Z de {v}")
    a2.set_xlabel("X")
    a2.set_ylabel("Z")
    a2.ticklabel_format(useOffset=False, style="plain")
    fig.colorbar(sc2, ax=a2, shrink=0.8)
    for lab in a1.get_xticklabels() + a2.get_xticklabels():
        lab.set_rotation(30)
    fig.tight_layout()
    return fig


def declustering(eda):
    R = eda.results["decluster"]
    doms = list(R)
    col = dom_color(eda.results["domains"])
    fig, axs = _grid(len(doms), ncol=2, w=4.2, h=2.8)
    for ax, d in zip(axs, doms):
        r = R[d]
        ax.plot(r["sizes"], r["means"], "o-", ms=3, color=col[d])
        ax.axhline(r["naive"], color="#888", ls=":", lw=1, label="média simples")
        ax.axvline(r["best_size"], color="#C8102E", ls="--", lw=1, label=f"célula {r['best_size']:.0f} m")
        ax.set_title(d)
        ax.set_xlabel("Tamanho da célula (m)")
        ax.set_ylabel(f"Média desagrupada de {eda.primary}")
        ax.legend()
    fig.tight_layout()
    return fig


def swath(eda, d, v=None):
    v = v or eda.primary
    sw = eda.results["swath"][d][v]
    fig, axs = plt.subplots(1, 3, figsize=(10.5, 2.9))
    for ax, axn in zip(axs, ("X", "Y", "Z")):
        s = sw[axn]
        if not s:
            ax.set_visible(False)
            continue
        c = np.array(s["centers"])
        ax2 = ax.twinx()
        ax2.bar(c, s["count"], width=(c[1] - c[0]) * 0.8 if len(c) > 1 else 1, color="#d9dee5", zorder=0)
        ax2.set_ylabel("Compostos", color="#888")
        ax2.grid(False)
        ax.set_zorder(ax2.get_zorder() + 1)
        ax.patch.set_visible(False)
        ax.plot(c, s["naive"], "o-", ms=3, color="#999", label="simples")
        ax.plot(c, s["declustered"], "o-", ms=3, color=NAVY, label="desagrupada")
        ax.set_xlabel(axn)
        ax.set_ylabel(v)
        ax.ticklabel_format(axis="x", useOffset=False, style="plain")
        for lab in ax.get_xticklabels():
            lab.set_rotation(30)
    axs[0].legend()
    fig.suptitle(f"Swath de {v} em {d}", fontweight="bold", fontsize=10)
    fig.tight_layout()
    return fig


def contacts(eda, v=None):
    v = v or eda.primary
    cts = eda.results["contacts"].get(v, [])
    if not cts:
        return None
    fig, axs = _grid(len(cts), ncol=2, w=4.2, h=2.8)
    for ax, c in zip(axs, cts):
        ax.plot(c["centers"], c["means"], "o-", ms=3, color=NAVY)
        ax.axvline(0, color="#C8102E", lw=1)
        ax.set_title(f"{c['pair'][0]}  |  {c['pair'][1]}  ({c['kind']})")
        ax.set_xlabel("Distância ao contato ao longo do furo (m)")
        ax.set_ylabel(v)
    fig.tight_layout()
    return fig


def variograms(eda, d, v=None):
    v = v or eda.primary
    ex = eda.results["vario"][d]
    fit = eda.results["vario_fit"][d][v]
    var = fit["variance"]
    fig, axs = plt.subplots(1, 3, figsize=(10.5, 3.0))
    series = [("DH", "Down-hole", fit["downhole"]), ("OMNI", "Omnidirecional horizontal", fit["omni"])]
    for ax, (k, title, f) in zip(axs[:2], series):
        e = ex[k][v]
        ax.plot(e["h"], e["gamma"], "o", ms=4, color=NAVY)
        for h, g, n in zip(e["h"], e["gamma"], e["npairs"]):
            ax.annotate(str(n), (h, g), fontsize=6, color="#888", xytext=(2, 3), textcoords="offset points")
        if f:
            hh = np.linspace(0, max(e["h"]) * 1.05, 200)
            ax.plot(hh, f["nugget"] + f["sill"] * sph(hh, f["range"]), color="#C8102E", lw=1.3,
                    label=f"C0={f['nugget']:.3g}  C={f['sill']:.3g}  a={f['range']:.0f} m")
            ax.legend(loc="lower right")
        if var:
            ax.axhline(var, color="#888", ls=":", lw=1)
        ax.set_title(title)
        ax.set_xlabel("h (m)")
        ax.set_ylabel("γ(h)")
        ax.set_ylim(bottom=0)
    ax = axs[2]
    for i, (k, f) in enumerate(fit["directional"].items()):
        e = ex[k][v]
        ax.plot(e["h"], e["gamma"], "o-", ms=3, lw=0.8, color=PALETTE[i + 1], label=f"Az {k[2:]}°")
    if var:
        ax.axhline(var, color="#888", ls=":", lw=1)
    ax.set_title("Direcionais horizontais")
    ax.set_xlabel("h (m)")
    ax.set_ylim(bottom=0)
    ax.legend()
    fig.suptitle(f"Variogramas de {v} em {d}", fontweight="bold", fontsize=10)
    fig.tight_layout()
    return fig


def closure(eda):
    cl = eda.results["closure"]
    if not cl:
        return None
    t = cl["total"]
    dom = eda.df_in[eda.domain].astype(str) if eda.domain in eda.df_in.columns else None
    fig, ax = plt.subplots(figsize=(6.5, 2.8))
    lo, hi = cl["range"]
    bins = np.arange(90, 110.5, 0.5)
    if dom is not None:
        doms = sorted(dom.unique())
        col = dom_color(eda.results["domains"])
        ax.hist([t[dom == d].dropna().clip(90, 110) for d in doms], bins=bins, stacked=True,
                color=[col.get(d, "#888") for d in doms], label=doms, edgecolor="white", lw=0.3)
        ax.legend()
    else:
        ax.hist(t.dropna().clip(90, 110), bins=bins, color=NAVY)
    ax.axvspan(lo, hi, color="#2E8B57", alpha=0.08)
    ax.set_xlabel("Soma dos óxidos (%)")
    ax.set_ylabel("Amostras")
    fig.tight_layout()
    return fig


def traces(eda):
    """Planta com as bocas e a projeção dos furos até a profundidade final."""
    dh = getattr(eda, "dh", None)
    if not dh:
        return None
    fig, ax = plt.subplots(figsize=(7.5, 4.6))
    no_s = set(dh["no_survey"])
    for h, (a, b) in dh["traces"].items():
        if any(not np.isfinite(v) for v in a + b):
            continue
        ax.plot([a[0], b[0]], [a[1], b[1]], color="#C8102E" if h in no_s else NAVY, lw=1)
        ax.plot(a[0], a[1], "o", ms=2.5, color="#C8102E" if h in no_s else NAVY)
    ax.set_aspect("equal", adjustable="datalim")
    ax.ticklabel_format(useOffset=False, style="plain")
    ax.set_xlabel("X")
    ax.set_ylabel("Y")
    ax.set_title("Bocas e traços dos furos (vermelho = sem survey)")
    for lab in ax.get_xticklabels():
        lab.set_rotation(30)
    fig.tight_layout()
    return fig
