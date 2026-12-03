"""Banco de furos em quatro tabelas (Collar, Survey, Litologia, Assay).

Faz o desurvey por mínima curvatura, atribui a litologia a cada intervalo de assay
pela maior sobreposição, converte litologia em domínio e checa a consistência
entre as tabelas. O resultado é a tabela de amostras que o GeoEDA analisa.

Convenções: azimute em graus a partir do norte, sentido horário; mergulho negativo
para baixo (valores positivos são lidos como descendentes, furo sempre para baixo).
"""

import math
import re
import unicodedata

import numpy as np
import pandas as pd

TABLE_ALIASES = {
    "collar": {
        "hole": ["HOLEID", "HOLE_ID", "BHID", "FURO", "ID_FURO", "IDFURO", "DHID", "HOLE", "SONDAGEM", "ID"],
        "x": ["X", "EAST", "EASTING", "LESTE", "ESTE", "COORD_X", "XCOLLAR", "X_COLLAR"],
        "y": ["Y", "NORTH", "NORTHING", "NORTE", "COORD_Y", "YCOLLAR", "Y_COLLAR"],
        "z": ["Z", "ELEV", "ELEVATION", "COTA", "RL", "COORD_Z", "ZCOLLAR", "Z_COLLAR"],
        "depth": ["DEPTH", "MAXDEPTH", "MAX_DEPTH", "EOH", "PROF", "PROFUNDIDADE", "PROF_FINAL", "COMPRIMENTO", "LENGTH", "TD"],
        "azimuth": ["AZIMUTH", "AZIMUTE", "AZI", "AZ", "BRG", "BEARING", "RUMO"],
        "dip": ["DIP", "MERGULHO", "INCL", "INCLINACAO", "INCLINATION", "MERG"],
    },
    "survey": {
        "hole": ["HOLEID", "HOLE_ID", "BHID", "FURO", "ID_FURO", "IDFURO", "DHID", "HOLE", "SONDAGEM", "ID"],
        "depth": ["DEPTH", "AT", "PROF", "PROFUNDIDADE", "DISTANCE", "DIST", "MD", "SURVEY_DEPTH", "DE", "FROM"],
        "azimuth": ["AZIMUTH", "AZIMUTE", "AZI", "AZ", "BRG", "BEARING", "RUMO"],
        "dip": ["DIP", "MERGULHO", "INCL", "INCLINACAO", "INCLINATION", "MERG"],
    },
    "litho": {
        "hole": ["HOLEID", "HOLE_ID", "BHID", "FURO", "ID_FURO", "IDFURO", "DHID", "HOLE", "SONDAGEM", "ID"],
        "from_": ["FROM", "DE", "INICIO", "DE_M", "FROM_M", "PROF_INI", "DEPTH_FROM"],
        "to": ["TO", "ATE", "A", "FIM", "ATE_M", "TO_M", "PROF_FIM", "DEPTH_TO"],
        "litho": ["LITO", "LITOLOGIA", "LITH", "LITHO", "LITHOLOGY", "ROCK", "ROCHA", "LITOTIPO", "COD_LITO", "CODE", "GEOLOGIA"],
    },
    "assay": {
        "hole": ["HOLEID", "HOLE_ID", "BHID", "FURO", "ID_FURO", "IDFURO", "DHID", "HOLE", "SONDAGEM", "ID"],
        "from_": ["FROM", "DE", "INICIO", "DE_M", "FROM_M", "PROF_INI", "DEPTH_FROM"],
        "to": ["TO", "ATE", "A", "FIM", "ATE_M", "TO_M", "PROF_FIM", "DEPTH_TO"],
    },
}

SHEET_HINTS = {
    "collar": ["COLLAR", "BOCA", "CABECA", "HEADER", "FUROS"],
    "survey": ["SURVEY", "DESVIO", "SURV", "ORIENTACAO", "DOWNHOLE"],
    "litho": ["LITO", "LITH", "GEOL", "LOG", "DESCRICAO"],
    "assay": ["ASSAY", "ANALI", "TEOR", "QUIMIC", "AMOSTR", "SAMPLE"],
}

DH_DEFAULTS = {
    "dogleg_warn": 5.0,          # graus a cada 30 m
    "eoh_tol": 0.05,             # m
    "contact_cross_frac": 0.9,   # fração mínima do intervalo na litologia majoritária
    "contact_cross_warn": 5.0,   # % de amostras atravessando contato
    "twin_dist": 1.0,            # m entre bocas de furo
}


def _norm(name):
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9_]", "", s.upper().replace(" ", "_").replace("-", "_"))


def detect_table_columns(df, table):
    normed = {_norm(c): c for c in df.columns}
    out, used = {}, set()
    for role, names in TABLE_ALIASES[table].items():
        for n in names:
            if n in normed and normed[n] not in used:
                out[role] = normed[n]
                used.add(normed[n])
                break
    return out


def guess_sheet(name):
    n = _norm(name)
    for table, hints in SHEET_HINTS.items():
        if any(h in n for h in hints):
            return table
    return None


# ---------------------------------------------------------------- geometria
def unit_vector(az, dip):
    a, d = math.radians(az), math.radians(-abs(dip))
    return np.array([math.cos(d) * math.sin(a), math.cos(d) * math.cos(a), math.sin(d)])


def _mc_step(t1, t2, length):
    cosb = float(np.clip(np.dot(t1, t2), -1.0, 1.0))
    beta = math.acos(cosb)
    rf = 1.0 if beta < 1e-9 else 2.0 / beta * math.tan(beta / 2.0)
    return (length / 2.0) * (t1 + t2) * rf


class HolePath:
    """Trajetória de um furo por mínima curvatura."""

    def __init__(self, collar_xyz, depths, az, dip):
        depths = np.asarray(depths, float)
        o = np.argsort(depths, kind="mergesort")
        depths = depths[o]
        az = np.asarray(az, float)[o]
        dip = np.asarray(dip, float)[o]
        if depths[0] > 0:
            depths = np.r_[0.0, depths]
            az = np.r_[az[0], az]
            dip = np.r_[dip[0], dip]
        self.D = depths
        self.T = [unit_vector(a, d) for a, d in zip(az, dip)]
        P = [np.asarray(collar_xyz, float)]
        for i in range(1, len(depths)):
            P.append(P[-1] + _mc_step(self.T[i - 1], self.T[i], depths[i] - depths[i - 1]))
        self.P = P

    def at(self, d):
        D, T, P = self.D, self.T, self.P
        if not math.isfinite(d):
            return np.array([np.nan] * 3)
        if d <= 0:
            return P[0] + d * T[0]
        i = int(np.searchsorted(D, d, side="right") - 1)
        if i >= len(D) - 1:
            return P[-1] + (d - D[-1]) * T[-1]
        t = (d - D[i]) / (D[i + 1] - D[i])
        v = (1 - t) * T[i] + t * T[i + 1]
        nv = float(np.linalg.norm(v))
        td = T[i] if nv < 1e-12 else v / nv
        return P[i] + _mc_step(T[i], td, d - D[i])

    def doglegs(self):
        """Severidade de dogleg (graus a cada 30 m) entre estações consecutivas."""
        out = []
        for i in range(1, len(self.D)):
            L = self.D[i] - self.D[i - 1]
            if L <= 0:
                continue
            b = math.degrees(math.acos(float(np.clip(np.dot(self.T[i - 1], self.T[i]), -1, 1))))
            out.append((float(self.D[i]), b * 30.0 / L))
        return out


def _intervals_qc(df, hole, f, t, tol=0.01):
    d = df[[hole, f, t]].copy()
    d["_i"] = np.arange(len(df))
    inv = int((~(d[t] - d[f] > 0)).sum())
    dv = d[d[t] - d[f] > 0].sort_values([hole, f, t], kind="mergesort")
    ov, gaps, glen = 0, 0, 0.0
    for _, g in dv.groupby(hole, sort=False):
        ff, tt = g[f].to_numpy(float), g[t].to_numpy(float)
        prev = tt[0]
        for k in range(1, len(ff)):
            if ff[k] < prev - tol:
                ov += 1
            elif ff[k] > prev + tol:
                gaps += 1
                glen += ff[k] - prev
            prev = max(prev, tt[k])
    return {"invalid": inv, "overlaps": ov, "gaps": gaps, "gap_length": glen}


# ---------------------------------------------------------------- montagem
def build_samples(collar, survey, litho, assay, cols=None, domain_map=None, cfg=None):
    """Monta a tabela de amostras desurveyada. Retorna (df, relatório)."""
    cfg = {**DH_DEFAULTS, **(cfg or {})}
    cols = cols or {}
    cc = {**detect_table_columns(collar, "collar"), **cols.get("collar", {})}
    sc = {**detect_table_columns(survey, "survey"), **cols.get("survey", {})} if survey is not None else {}
    lc = {**detect_table_columns(litho, "litho"), **cols.get("litho", {})} if litho is not None else {}
    ac = {**detect_table_columns(assay, "assay"), **cols.get("assay", {})}
    for role in ("hole", "x", "y", "z"):
        if role not in cc:
            raise ValueError(f"Collar sem coluna de {role}")
    for role in ("hole", "from_", "to"):
        if role not in ac:
            raise ValueError(f"Assay sem coluna de {role}")
    num = lambda s: pd.to_numeric(s, errors="coerce")  # noqa: E731
    hid = lambda s: s.astype(str).str.strip()  # noqa: E731

    rep = {"cols": {"collar": cc, "survey": sc, "litho": lc, "assay": ac}}
    co = pd.DataFrame({"H": hid(collar[cc["hole"]]), "X": num(collar[cc["x"]]), "Y": num(collar[cc["y"]]),
                       "Z": num(collar[cc["z"]])})
    co["DEPTH"] = num(collar[cc["depth"]]) if "depth" in cc else np.nan
    co["AZ"] = num(collar[cc["azimuth"]]) if "azimuth" in cc else np.nan
    co["DIP"] = num(collar[cc["dip"]]) if "dip" in cc else np.nan
    dup_ids = sorted(co.H[co.H.duplicated()].unique().tolist())
    bad_xyz = sorted(co.H[co[["X", "Y", "Z"]].isna().any(axis=1)].tolist())
    co = co.drop_duplicates("H", keep="first")
    co = co[co[["X", "Y", "Z"]].notna().all(axis=1)]
    rep.update(n_collar=int(len(collar)), dup_collar=dup_ids, collar_no_xyz=bad_xyz)

    asy = assay.copy()
    asy["_H"] = hid(assay[ac["hole"]])
    asy["_F"] = num(assay[ac["from_"]])
    asy["_T"] = num(assay[ac["to"]])

    lit = None
    if litho is not None and lc.get("litho"):
        lit = pd.DataFrame({"H": hid(litho[lc["hole"]]), "F": num(litho[lc["from_"]]), "T": num(litho[lc["to"]]),
                            "L": litho[lc["litho"]].astype(str).str.strip()})
        lit.loc[litho[lc["litho"]].isna(), "L"] = "SEM_LITO"
        rep["litho_qc"] = _intervals_qc(lit, "H", "F", "T")
        rep["n_litho"] = int(len(lit))

    # profundidade final: collar ou o maior TO das tabelas
    maxto = asy.groupby("_H")["_T"].max()
    if lit is not None:
        maxto = pd.concat([maxto, lit.groupby("H")["T"].max()], axis=1).max(axis=1)
    rep["collar_no_depth"] = int(co.DEPTH.isna().sum()) if "depth" in cc else None
    co["EOH"] = co.DEPTH.where(co.DEPTH.notna(), co.H.map(maxto))

    # órfãos
    cset = set(co.H)
    orph_a = sorted(set(asy["_H"]) - cset)
    orph_l = sorted(set(lit.H) - cset) if lit is not None else []
    orph_s = []
    sv = None
    if survey is not None and sc.get("hole") and sc.get("depth") and sc.get("azimuth") and sc.get("dip"):
        sv = pd.DataFrame({"H": hid(survey[sc["hole"]]), "D": num(survey[sc["depth"]]),
                           "AZ": num(survey[sc["azimuth"]]), "DIP": num(survey[sc["dip"]])})
        bad_angle = sv[(sv.AZ < 0) | (sv.AZ > 360) | (sv.DIP.abs() > 90) | sv[["D", "AZ", "DIP"]].isna().any(axis=1)]
        rep["survey_bad"] = int(len(bad_angle))
        sv = sv.drop(bad_angle.index)
        orph_s = sorted(set(sv.H) - cset)
        rep["n_survey"] = int(len(survey))
    else:
        rep["survey_bad"] = 0
        rep["n_survey"] = 0
    rep.update(orphan_assay=orph_a, orphan_litho=orph_l, orphan_survey=orph_s,
               n_orphan_assay_rows=int(asy["_H"].isin(orph_a).sum()))
    rep["collar_no_assay"] = sorted(cset - set(asy["_H"]))

    # trajetórias
    paths, no_survey, deep_survey, doglegs = {}, [], [], []
    sv_groups = dict(tuple(sv.groupby("H"))) if sv is not None else {}
    for r in co.itertuples(index=False):
        g = sv_groups.get(r.H)
        if g is None or len(g) == 0:
            no_survey.append(r.H)
            az = r.AZ if math.isfinite(r.AZ) else 0.0
            dip = r.DIP if math.isfinite(r.DIP) else -90.0
            p = HolePath((r.X, r.Y, r.Z), [0.0], [az], [dip])
        else:
            p = HolePath((r.X, r.Y, r.Z), g.D.to_numpy(), g.AZ.to_numpy(), g.DIP.to_numpy())
            if math.isfinite(r.EOH) and g.D.max() > r.EOH + cfg["eoh_tol"]:
                deep_survey.append(r.H)
            for dd, sev in p.doglegs():
                if sev > cfg["dogleg_warn"]:
                    doglegs.append({"hole": r.H, "depth": dd, "severity": sev})
        paths[r.H] = p
    rep.update(no_survey=sorted(no_survey), survey_beyond_eoh=sorted(deep_survey), doglegs=doglegs)

    # posições das amostras
    asy = asy[asy["_H"].isin(cset)].copy()
    mid = (asy["_F"] + asy["_T"]) / 2.0
    xyz = np.array([paths[h].at(m) for h, m in zip(asy["_H"], mid)]) if len(asy) else np.zeros((0, 3))
    eoh = asy["_H"].map(co.set_index("H").EOH)
    beyond = asy["_T"] > eoh + cfg["eoh_tol"]
    rep["assay_beyond_eoh"] = int(beyond.sum())
    rep["assay_beyond_eoh_holes"] = sorted(asy.loc[beyond, "_H"].unique().tolist())

    # litologia por maior sobreposição
    lito = np.array(["SEM_LITO"] * len(asy), dtype=object)
    frac = np.full(len(asy), np.nan)
    if lit is not None:
        lg = {h: g.sort_values("F", kind="mergesort") for h, g in lit.dropna(subset=["F", "T"]).groupby("H")}
        F, T, H = asy["_F"].to_numpy(float), asy["_T"].to_numpy(float), asy["_H"].to_numpy()
        for k in range(len(asy)):
            g = lg.get(H[k])
            if g is None or not (T[k] > F[k]):
                continue
            ov = np.clip(np.minimum(g["T"].to_numpy(), T[k]) - np.maximum(g["F"].to_numpy(), F[k]), 0, None)
            if ov.sum() <= 0:
                continue
            acc = {}
            for code, o in zip(g["L"].to_numpy(), ov):
                if o > 0:
                    acc[code] = acc.get(code, 0.0) + o
            best = max(acc.items(), key=lambda kv: kv[1])  # primeiro em caso de empate
            lito[k] = best[0]
            frac[k] = best[1] / (T[k] - F[k])
    valid_len = (asy["_T"] - asy["_F"] > 0).to_numpy()
    rep["assay_no_litho"] = int(((lito == "SEM_LITO") & valid_len).sum()) if lit is not None else None
    crossing = (frac < cfg["contact_cross_frac"])
    rep["assay_crossing"] = int(np.nansum(crossing))
    nv = int(np.isfinite(frac).sum())
    rep["assay_crossing_pct"] = 100.0 * rep["assay_crossing"] / nv if nv else 0.0

    dm = domain_map or {}
    out = pd.DataFrame({"HOLEID": asy["_H"].to_numpy(), "FROM": asy["_F"].to_numpy(), "TO": asy["_T"].to_numpy(),
                        "X": xyz[:, 0] if len(asy) else [], "Y": xyz[:, 1] if len(asy) else [],
                        "Z": xyz[:, 2] if len(asy) else [], "LITO": lito,
                        "DOMINIO": [dm.get(l, l) or l for l in lito]})
    reserved = {ac["hole"], ac["from_"], ac["to"], "_H", "_F", "_T"}
    for c in assay.columns:
        if c not in reserved and c not in out.columns:
            out[c] = asy[c].to_numpy()
    # bocas de furo muito próximas (furos gêmeos)
    twins = 0
    if len(co) > 1:
        from scipy.spatial import cKDTree
        tree = cKDTree(co[["X", "Y"]].to_numpy(float))
        twins = len(tree.query_pairs(cfg["twin_dist"]))
    rep["twin_collars"] = twins
    rep["n_holes_used"] = int(out.HOLEID.nunique())
    rep["traces"] = {h: [p.P[0].tolist(), p.at(co.set_index("H").EOH.get(h, p.D[-1])).tolist()] for h, p in paths.items()}
    rep["litho_codes"] = pd.Series(lito).value_counts().to_dict()
    rep["domain_map"] = dict(dm)
    return out, rep


# ---------------------------------------------------------------- checklist
def checks(rep, fmt):
    from .core import ATENCAO, CRITICO, OK, _pl
    C = []

    def add(item, status, detail, rec=""):
        C.append({"categoria": "Furos", "item": item, "status": status, "detalhe": detail, "recomendacao": rec})

    def lst(v, n=8):
        return ", ".join(v[:n]) + (f" e mais {len(v) - n}" if len(v) > n else "")

    st = CRITICO if rep["dup_collar"] or rep["collar_no_xyz"] else OK
    det = f"{rep['n_collar']} furos no collar, {rep['n_holes_used']} com amostras usadas."
    if rep["dup_collar"]:
        det += f" Furos repetidos no collar: {lst(rep['dup_collar'])}."
    if rep["collar_no_xyz"]:
        det += f" Sem coordenada: {lst(rep['collar_no_xyz'])}."
    add("Tabela collar", st, det, "Cada furo deve aparecer uma vez no collar, com X, Y e Z." if st != OK else "")

    orph = rep["orphan_assay"] + [h for h in rep["orphan_litho"] if h not in rep["orphan_assay"]]
    add("Furos fora do collar", CRITICO if orph else OK,
        (f"{_pl(len(rep['orphan_assay']), 'furo', 'furos')} do assay ({_pl(rep['n_orphan_assay_rows'], 'amostra', 'amostras')}) e {len(rep['orphan_litho'])} da litologia "
         f"não existem no collar: {lst(orph)}." if orph else "Todos os furos do assay e da litologia estão no collar.")
        + (f" Survey com {_pl(len(rep['orphan_survey']), 'furo', 'furos')} fora do collar." if rep["orphan_survey"] else ""),
        "Sem collar o furo não tem posição e ficou fora da análise. Conferir o código do furo nas tabelas." if orph else "")

    ns = rep["no_survey"]
    sb = rep["survey_bad"]
    st = CRITICO if sb else (ATENCAO if ns else OK)
    det = (f"{_pl(len(ns), 'furo', 'furos')} sem survey ({lst(ns)}), posicionados com o azimute e o mergulho do collar ou como verticais." if ns
           else "Todos os furos têm survey.")
    if sb:
        det += f" {_pl(sb, 'estação', 'estações')} com azimute fora de 0-360°, mergulho fora de ±90° ou campo vazio, descartadas."
    add("Survey", st, det, "Furo sem survey real carrega erro de posição que cresce com a profundidade." if ns or sb else "")

    dl = rep["doglegs"]
    add("Desvio do furo (dogleg)", ATENCAO if dl else OK,
        (f"{_pl(len(dl), 'trecho', 'trechos')} com dogleg acima do limite: "
         + "; ".join(f"{d['hole']} a {fmt(d['depth'], 1)} m ({fmt(d['severity'], 1)}°/30 m)" for d in dl[:6]) + "."
         if dl else "Nenhuma mudança brusca de direção entre estações."),
        "Mudança brusca entre estações costuma ser erro de leitura ou de digitação do survey." if dl else "")

    be, sd = rep["assay_beyond_eoh"], rep["survey_beyond_eoh"]
    add("Profundidade final", ATENCAO if be or sd else OK,
        (f"{_pl(be, 'amostra', 'amostras')} abaixo da profundidade final do collar" + (f" ({lst(rep['assay_beyond_eoh_holes'])})" if be else "")
         + f"; {_pl(len(sd), 'furo', 'furos')} com survey abaixo da profundidade final.")
        + ("" if rep["collar_no_depth"] in (None, 0) else f" {_pl(rep['collar_no_depth'], 'furo', 'furos')} sem profundidade no collar (usado o maior TO)."),
        "Corrigir a profundidade final no collar ou os intervalos." if be or sd else "")

    if rep.get("litho_qc"):
        q = rep["litho_qc"]
        st = CRITICO if q["invalid"] or q["overlaps"] else (ATENCAO if q["gaps"] else OK)
        add("Tabela de litologia", st,
            f"{rep['n_litho']} intervalos; {q['invalid']} com FROM >= TO, {_pl(q['overlaps'], 'sobreposição', 'sobreposições')}, {_pl(q['gaps'], 'lacuna', 'lacunas')} ({fmt(q['gap_length'], 1)} m).",
            "Sobreposição na litologia deixa o domínio ambíguo; corrigir antes de estimar." if st == CRITICO else
            ("Trecho sem litologia vira SEM_LITO e fica fora dos domínios." if st == ATENCAO else ""))
        nl = rep["assay_no_litho"] or 0
        cr = rep["assay_crossing_pct"]
        add("Assay x litologia", ATENCAO if nl or cr >= DH_DEFAULTS["contact_cross_warn"] else OK,
            f"{_pl(nl, 'amostra', 'amostras')} sem litologia (SEM_LITO); {_pl(rep['assay_crossing'], 'amostra', 'amostras')} ({fmt(cr, 1)}%) atravessando contato com menos de 90% do comprimento na litologia atribuída.",
            "Amostra atravessando contato mistura domínios; revisar o protocolo de amostragem nos contatos." if nl or cr >= DH_DEFAULTS["contact_cross_warn"] else "")
    else:
        add("Tabela de litologia", ATENCAO, "Sem tabela de litologia: todos os furos ficam num domínio só.",
            "Carregar a litologia para separar os domínios de estimativa.")

    if rep["twin_collars"]:
        add("Bocas de furo coincidentes", ATENCAO, f"{_pl(rep['twin_collars'], 'par', 'pares')} de furos com bocas a menos de 1 m.",
            "Furos gêmeos são úteis para validação, mas confira se não é furo duplicado com outro nome.")
    return C
