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


SAMPLE_DOMAIN_MAP = {"CG": "CANGA", "HF": "HEMATITA", "IF": "ITABIRITO", "IC": "ITABIRITO", "FL": "ESTERIL"}
X0, Y0 = 650000.0, 7780000.0


def generate_tables(seed=7):
    """Banco sintético em quatro tabelas: collar, survey, litologia e assay."""
    from .drillhole import HolePath

    rng = np.random.default_rng(seed)
    f_fe = _Field(rng, (260, 160, 18))
    f_al = _Field(rng, (200, 120, 12))
    f_p = _Field(rng, (180, 120, 10))
    holes = []
    for gx in range(0, 1601, 100):
        for gy in range(0, 801, 100):
            holes.append((f"FD{len(holes) + 1:04d}", gx + rng.normal(0, 4), gy + rng.normal(0, 4), "GRID"))
    for i in range(5):
        for j in range(5):
            holes.append((f"FI{len(holes) + 1:04d}", 962.5 + 25 * i, 362.5 + 25 * j, "INFILL"))
    collar, survey, litho, rows = [], [], [], []
    for hid, hx, hy, kind in holes:
        zc = 1150 + 30 * np.sin(hx / 400) + 20 * np.cos(hy / 300)
        depth = round(float(rng.uniform(80, 160)), 2)
        inclined = kind == "GRID" and rng.random() < 0.2
        if inclined:
            st = np.arange(0, depth, 30.0)
            sdip = -70 - 0.03 * st + rng.normal(0, 0.3, len(st))
            saz = 270 + 0.02 * st + rng.normal(0, 0.3, len(st))
        else:
            st, sdip, saz = np.array([0.0]), np.array([-90.0]), np.array([0.0])
        collar.append((hid, round(hx + X0, 2), round(hy + Y0, 2), round(zc, 2), depth,
                       270.0 if inclined else 0.0, -70.0 if inclined else -90.0))
        for d_, a_, p_ in zip(st, saz, sdip):
            survey.append((hid, float(d_), round(float(a_), 2), round(float(p_), 2)))
        path = HolePath((hx, hy, zc), st, saz, sdip)
        t_cg = max(0.0, 3 + 2 * rng.normal())
        steps = np.arange(0, depth, 0.5)
        lit = []
        for s_ in steps:
            x, y, z = path.at(s_)
            lit.append(_litho_at(x, y, zc - z, t_cg))
        segs, a0 = [], 0.0
        for k in range(1, len(steps)):
            if lit[k] != lit[k - 1]:
                segs.append((a0, float(steps[k]), lit[k - 1]))
                a0 = float(steps[k])
        segs.append((a0, depth, lit[-1]))
        for a_, b_, lt in segs:
            litho.append((hid, round(a_, 2), round(b_, 2), lt))
            p0 = a_
            while p0 < b_ - 1e-6:
                L = rng.choice([3.0, 4.0]) if lt == "FL" else rng.choice([2.0, 1.0, 1.5, 2.5, 3.0], p=[0.70, 0.15, 0.05, 0.05, 0.05])
                q = min(b_, p0 + L)
                if b_ - q < 0.3:
                    q = b_
                x, y, z = path.at((p0 + q) / 2)
                rows.append((hid, round(p0, 2), round(q, 2), lt, x, y, z))
                p0 = q
    df = pd.DataFrame(rows, columns=["HOLEID", "FROM", "TO", "LITO", "XL", "YL", "Z"])
    xl, yl, zl = df.XL.to_numpy(), df.YL.to_numpy(), df.Z.to_numpy()
    g1, g2, g3 = f_fe(xl, yl, zl), f_al(xl, yl, zl), f_p(xl, yl, zl)
    n = len(df)
    par = np.array([LITHO[l][:8] for l in df.LITO], float)
    fe = par[:, 0] + par[:, 1] * (0.85 * g1 + 0.53 * rng.normal(size=n))
    # zona rica no centro da malha adensada (gera o agrupamento preferencial)
    bump = np.exp(-((xl - 1012) ** 2 + (yl - 412) ** 2) / (2 * 140.0 ** 2))
    rich = np.isin(df.LITO, ["HF", "IF", "CG"])
    fe = np.clip(fe + rich * bump * par[:, 1] * 1.8, 0.5, 69.5)
    al = np.minimum(par[:, 2] * np.exp(0.5 * (0.8 * g2 + 0.6 * rng.normal(size=n))), 38.0)
    p = par[:, 3] * np.exp(0.45 * (0.8 * g3 + 0.6 * rng.normal(size=n)))
    mn = par[:, 4] * np.exp(0.6 * rng.normal(size=n))
    ppc = np.clip(par[:, 5] + par[:, 6] * rng.normal(size=n), 0.05, None)
    others = np.clip(par[:, 7] + 0.3 * rng.normal(size=n), 0, None)
    sio2 = np.clip(100 - (fe * 1.4297 + al + p * 2.2914 + mn * 1.2912 + ppc) - others + rng.normal(0, 0.5, n), 0.1, None)
    full = pd.DataFrame({
        "HOLEID": df.HOLEID, "FROM": df.FROM, "TO": df.TO, "X": (df.XL + X0).round(2), "Y": (df.YL + Y0).round(2),
        "Z": df.Z.round(2), "LITO": df.LITO, "DOMINIO": [LITHO[l][8] for l in df.LITO],
        "FE": fe.round(2), "SIO2": sio2.round(2), "AL2O3": al.round(3), "P": p.round(3), "MN": mn.round(3), "PPC": ppc.round(2),
    })
    full = _plant_problems(full, rng)
    assay = full[["HOLEID", "FROM", "TO", "FE", "SIO2", "AL2O3", "P", "MN", "PPC"]].copy()
    collar = pd.DataFrame(collar, columns=["HOLEID", "X", "Y", "Z", "DEPTH", "AZI", "DIP"])
    survey = pd.DataFrame(survey, columns=["HOLEID", "DEPTH", "AZI", "DIP"])
    litho = pd.DataFrame(litho, columns=["HOLEID", "FROM", "TO", "LITO"])
    return _plant_drillhole_problems(collar, survey, litho, assay, rng)


def _plant_drillhole_problems(collar, survey, litho, assay, rng):
    collar, survey, litho, assay = collar.copy(), survey.copy(), litho.copy(), assay.copy()
    inclined = survey.HOLEID[survey.duplicated("HOLEID", keep=False)].unique()
    vertical = [h for h in collar.HOLEID if h not in set(inclined) and h.startswith("FD")]
    # furos sem survey (um inclinado e dois verticais)
    nos = [inclined[0], vertical[10], vertical[40]]
    survey = survey[~survey.HOLEID.isin(nos)]
    # dogleg: estação com mergulho trocado
    h = inclined[3]
    k = survey.index[(survey.HOLEID == h) & (survey.DEPTH == 60.0)]
    survey.loc[k, "DIP"] = survey.loc[k, "DIP"] + 15
    # estação de survey abaixo da profundidade final
    h = inclined[5]
    eoh = float(collar.loc[collar.HOLEID == h, "DEPTH"].iloc[0])
    survey = pd.concat([survey, pd.DataFrame([(h, round(eoh + 10, 2), 271.0, -74.0)], columns=survey.columns)])
    # profundidade do collar menor que o último assay
    h = vertical[60]
    collar.loc[collar.HOLEID == h, "DEPTH"] = collar.loc[collar.HOLEID == h, "DEPTH"] - 4
    # furos no assay que não existem no collar
    src = assay[assay.HOLEID == vertical[5]].head(10)
    assay = pd.concat([assay, src.assign(HOLEID="FD9998"), src.assign(HOLEID="FD9999")])
    # lacuna e sobreposição na litologia
    h = vertical[70]
    idx = litho.index[litho.HOLEID == h]
    if len(idx) >= 3:
        litho = litho.drop(idx[1])
    h = vertical[80]
    idx = litho.index[litho.HOLEID == h]
    if len(idx) >= 2:
        litho.loc[idx[0], "TO"] = litho.loc[idx[0], "TO"] + 1.0
    sort = lambda d, c: d.sort_values(c, kind="mergesort").reset_index(drop=True)  # noqa: E731
    return {"collar": sort(collar, ["HOLEID"]), "survey": sort(survey, ["HOLEID", "DEPTH"]),
            "litho": sort(litho, ["HOLEID", "FROM"]), "assay": sort(assay, ["HOLEID", "FROM"])}


def generate(seed=7):
    """Banco sintético já combinado numa tabela única (desurvey feito)."""
    from .drillhole import build_samples
    t = generate_tables(seed)
    df, _ = build_samples(t["collar"], t["survey"], t["litho"], t["assay"], domain_map=SAMPLE_DOMAIN_MAP)
    return df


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


DATA = Path(__file__).parent / "data"
TABLE_FILES = {"collar": "exemplo_collar.csv", "survey": "exemplo_survey.csv",
               "litho": "exemplo_litologia.csv", "assay": "exemplo_assay.csv"}


def load_sample():
    """Banco de exemplo em tabela única (lê o CSV distribuído com o pacote; gera se não encontrar)."""
    here = DATA / "exemplo_qf_sondagem.csv"
    if here.exists():
        from .io import read_table
        return read_table(here)
    return generate()


def load_sample_tables():
    """Banco de exemplo em quatro tabelas: dict com collar, survey, litho e assay."""
    from .io import read_table
    if all((DATA / f).exists() for f in TABLE_FILES.values()):
        return {k: read_table(DATA / f) for k, f in TABLE_FILES.items()}
    return generate_tables()


if __name__ == "__main__":
    from .drillhole import build_samples
    t = generate_tables()
    DATA.mkdir(exist_ok=True)
    for k, f in TABLE_FILES.items():
        t[k].to_csv(DATA / f, index=False)
    df, rep = build_samples(t["collar"], t["survey"], t["litho"], t["assay"], domain_map=SAMPLE_DOMAIN_MAP)
    df.to_csv(DATA / "exemplo_qf_sondagem.csv", index=False)
    print({k: len(v) for k, v in t.items()}, "->", len(df), "amostras combinadas")
