"""Banco de sondagem sintético de minério de ferro, calibrado para o Quadrilátero Ferrífero.

Serve para testar o app. Tem problemas plantados de propósito, para o relatório
ter o que apontar: duplicatas, FROM >= TO, sobreposições, lacunas, códigos -99,
valores < LD, texto "<0.01", teores fora do limite físico, erro de fechamento,
outliers de P e Al2O3 e malha adensada em zona rica (agrupamento preferencial).
"""

from pathlib import Path

import numpy as np
import pandas as pd

LITHO = {
    #        Fe    sd   Al2O3 P      Mn    PPC  sdPPC outros dominio
    "CG": (57.0, 4.0, 4.0, 0.100, 0.08, 7.0, 1.5, 0.6, "CANGA"),
    "HF": (64.5, 2.0, 0.9, 0.045, 0.08, 1.8, 0.6, 0.3, "HEMATITA"),
    "IF": (47.0, 5.0, 0.7, 0.035, 0.08, 1.2, 0.5, 0.3, "ITABIRITO"),
    "IC": (38.0, 4.0, 0.4, 0.025, 0.06, 0.5, 0.3, 0.3, "ITABIRITO"),
    "FL": (9.0, 4.0, 17.0, 0.060, 0.30, 6.0, 1.5, 2.5, "ESTERIL"),
}


class _Field:
    """Campo gaussiano por soma de cossenos aleatórios (covariância gaussiana anisotrópica)."""

    def __init__(self, rng, ranges, m=300):
        self.w = rng.normal(size=(m, 3)) / np.asarray(ranges)[None, :] * np.sqrt(2.0)
        self.phi = rng.uniform(0, 2 * np.pi, m)
        self.m = m

    def __call__(self, x, y, z):
        p = np.column_stack([x, y, z])
        return np.sqrt(2.0 / self.m) * np.cos(p @ self.w.T + self.phi).sum(axis=1)


def _litho_at(x, y, d, rng_cg):
    if x > 1350 + 0.4 * d:
        return "FL"
    t_cg = rng_cg if x < 1200 else 0.0
    if d < t_cg:
        return "CG"
    th_hf = 45 * np.exp(-((x - 1000) ** 2 / (2 * 330 ** 2) + (y - 420) ** 2 / (2 * 230 ** 2)))
    if d < t_cg + th_hf:
        return "HF"
    if d < t_cg + th_hf + 35:
        return "IF"
    return "IC"


def generate(seed=7):
    rng = np.random.default_rng(seed)
    f_fe = _Field(rng, (260, 160, 18))
    f_al = _Field(rng, (200, 120, 12))
    f_p = _Field(rng, (180, 120, 10))
    holes = []
    for i, gx in enumerate(range(0, 1601, 100)):
        for j, gy in enumerate(range(0, 801, 100)):
            holes.append((f"FD{len(holes) + 1:04d}", gx + rng.normal(0, 4), gy + rng.normal(0, 4), "GRID"))
    for i in range(5):
        for j in range(5):
            holes.append((f"FI{len(holes) + 1:04d}", 962.5 + 25 * i, 362.5 + 25 * j, "INFILL"))
    rows = []
    for hid, hx, hy, kind in holes:
        zc = 1150 + 30 * np.sin(hx / 400) + 20 * np.cos(hy / 300)
        depth = rng.uniform(80, 160)
        inclined = kind == "GRID" and rng.random() < 0.2
        dip = np.radians(70 if inclined else 90)
        az = np.radians(270)
        t_cg = max(0.0, 3 + 2 * rng.normal())
        # litologia ao longo do furo a cada 0,5 m
        steps = np.arange(0, depth, 0.5)
        lit = []
        for s in steps:
            x = hx + s * np.cos(dip) * np.sin(az)
            y = hy + s * np.cos(dip) * np.cos(az)
            d = s * np.sin(dip)
            lit.append(_litho_at(x, y, d, t_cg))
        # trechos contínuos
        segs = []
        a = 0.0
        for k in range(1, len(steps)):
            if lit[k] != lit[k - 1]:
                segs.append((a, steps[k], lit[k - 1]))
                a = steps[k]
        segs.append((a, depth, lit[-1]))
        for a, b, lt in segs:
            p = a
            while p < b - 1e-6:
                if lt == "FL":
                    L = rng.choice([3.0, 4.0])
                else:
                    L = rng.choice([2.0, 1.0, 1.5, 2.5, 3.0], p=[0.70, 0.15, 0.05, 0.05, 0.05])
                q = min(b, p + L)
                if b - q < 0.3:
                    q = b
                rows.append((hid, round(p, 2), round(q, 2), lt, hx, hy, zc, dip, az, kind))
                p = q
    df = pd.DataFrame(rows, columns=["HOLEID", "FROM", "TO", "LITO", "HX", "HY", "ZC", "DIP", "AZ", "KIND"])
    mid = (df.FROM + df.TO) / 2
    df["X"] = df.HX + mid * np.cos(df.DIP) * np.sin(df.AZ) + 650000
    df["Y"] = df.HY + mid * np.cos(df.DIP) * np.cos(df.AZ) + 7780000
    df["Z"] = df.ZC - mid * np.sin(df.DIP)
    xl, yl, zl = df.X - 650000, df.Y - 7780000, df.Z
    g1, g2, g3 = f_fe(xl, yl, zl), f_al(xl, yl, zl), f_p(xl, yl, zl)
    n = len(df)
    par = np.array([LITHO[l][:8] for l in df.LITO], float)
    fe = par[:, 0] + par[:, 1] * (0.85 * g1 + 0.53 * rng.normal(size=n))
    # zona rica no centro da malha adensada (gera o agrupamento preferencial)
    bump = np.exp(-((xl - 1012) ** 2 + (yl - 412) ** 2) / (2 * 140.0 ** 2))
    rich = np.isin(df.LITO, ["HF", "IF", "CG"])
    fe = fe + rich * bump * par[:, 1] * 1.8
    fe = np.clip(fe, 0.5, 69.5)
    al = np.minimum(par[:, 2] * np.exp(0.5 * (0.8 * g2 + 0.6 * rng.normal(size=n))), 38.0)
    p = par[:, 3] * np.exp(0.45 * (0.8 * g3 + 0.6 * rng.normal(size=n)))
    mn = par[:, 4] * np.exp(0.6 * rng.normal(size=n))
    ppc = np.clip(par[:, 5] + par[:, 6] * rng.normal(size=n), 0.05, None)
    others = np.clip(par[:, 7] + 0.3 * rng.normal(size=n), 0, None)
    sio2 = 100 - (fe * 1.4297 + al + p * 2.2914 + mn * 1.2912 + ppc) - others + rng.normal(0, 0.5, n)
    sio2 = np.clip(sio2, 0.1, None)
    out = pd.DataFrame({
        "HOLEID": df.HOLEID, "FROM": df.FROM, "TO": df.TO,
        "X": df.X.round(2), "Y": df.Y.round(2), "Z": df.Z.round(2),
        "LITO": df.LITO, "DOMINIO": [LITHO[l][8] for l in df.LITO],
        "FE": fe.round(2), "SIO2": sio2.round(2), "AL2O3": al.round(3), "P": p.round(3),
        "MN": mn.round(3), "PPC": ppc.round(2),
    })
    return _plant_problems(out, rng)


def _plant_problems(df, rng):
    df = df.copy()
    df["MN"] = df["MN"].astype(object)
    n = len(df)
    pick = lambda k: rng.choice(n, k, replace=False)  # noqa: E731
    # Valores ausentes
    df.loc[pick(int(0.015 * n)), "AL2O3"] = np.nan
    df.loc[pick(int(0.02 * n)), "MN"] = np.nan
    # Códigos de sem dado
    df.loc[pick(6), "P"] = -99
    df.loc[pick(3), "AL2O3"] = -999
    # Abaixo do limite de detecção
    df.loc[pick(15), "P"] = -0.005
    df.loc[pick(5), "MN"] = "<0.01"
    # Outliers de P (bolsão fosforoso perto da canga) e Al2O3 (lente argilosa)
    near = df.index[(df.DOMINIO.isin(["CANGA", "HEMATITA"])) & (df.X.between(650300, 650600))]
    df.loc[rng.choice(near, 12, replace=False), "P"] = rng.uniform(0.6, 2.4, 12).round(3)
    hem = df.index[df.DOMINIO == "HEMATITA"]
    df.loc[rng.choice(hem, 5, replace=False), "AL2O3"] = rng.uniform(18, 26, 5).round(2)
    # Erro de digitação: Fe acima do limite físico
    df.loc[rng.choice(hem, 1), "FE"] = 76.3
    # Erro de fechamento (SiO2 lançado com +10)
    ks = pick(8)
    df.loc[ks, "SIO2"] = df.loc[ks, "SIO2"].to_numpy() + 10
    # Lacunas: remove amostras no meio de alguns furos
    holes = df.HOLEID.unique()
    drop = []
    for h in rng.choice(holes, 8, replace=False):
        idx = df.index[df.HOLEID == h]
        if len(idx) > 10:
            k = rng.integers(3, len(idx) - 4)
            drop += list(idx[k:k + rng.integers(1, 4)])
    df = df.drop(drop)
    # Sobreposições
    for h in rng.choice(holes, 2, replace=False):
        idx = df.index[df.HOLEID == h]
        k = idx[len(idx) // 2]
        df.loc[k, "FROM"] = df.loc[k, "FROM"] - 0.5
    # FROM >= TO
    k1, k2 = rng.choice(df.index, 2, replace=False)
    df.loc[k1, ["FROM", "TO"]] = df.loc[k1, ["TO", "FROM"]].to_numpy()
    df.loc[k2, "TO"] = df.loc[k2, "FROM"]
    # Duplicatas exatas
    dups = df.loc[rng.choice(df.index, 3, replace=False)]
    df = pd.concat([df, dups]).sort_values(["HOLEID", "FROM"], kind="mergesort").reset_index(drop=True)
    return df


def load_sample():
    """Banco de exemplo (lê o CSV distribuído com o pacote; gera se não encontrar)."""
    here = Path(__file__).parent / "data" / "exemplo_qf_sondagem.csv"
    if here.exists():
        from .io import read_table
        return read_table(here)
    return generate()


if __name__ == "__main__":
    import sys
    target = sys.argv[1] if len(sys.argv) > 1 else "exemplo_qf_sondagem.csv"
    d = generate()
    d.to_csv(target, index=False)
    print(f"{len(d)} amostras, {d.HOLEID.nunique()} furos -> {target}")
