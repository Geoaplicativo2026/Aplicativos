"""Orquestra a análise exploratória completa e monta o checklist de validação."""

import math

import numpy as np
import pandas as pd

from . import composite, decluster, outliers, qaqc, spatial, stats, variogram
from .config import make_config
from .io import apply_sentinels, detect_columns

OK, ATENCAO, CRITICO = "OK", "ATENÇÃO", "CRÍTICO"


def _pl(n, sing, plur):
    return f"{n} {sing if n == 1 else plur}"


def _f(v, nd=2):
    if v is None or (isinstance(v, float) and not math.isfinite(v)):
        return "-"
    return f"{v:,.{nd}f}".replace(",", "X").replace(".", ",").replace("X", ".")


class GeoEDA:
    """Análise exploratória de dados de sondagem para validação antes da estimativa.

    Exemplo::

        from geoeda import GeoEDA, load_sample
        eda = GeoEDA(load_sample()).run()
        eda.report_html("relatorio_eda.html")
    """

    def __init__(self, df, hole=None, x=None, y=None, z=None, from_=None, to=None, domain=None,
                 litho=None, variables=None, primary=None, config=None, title=None, drillhole_report=None):
        auto = detect_columns(df)
        self.dh = drillhole_report
        self.df_in = df.copy()
        self.hole = hole or auto.get("hole")
        self.x = x or auto.get("x")
        self.y = y or auto.get("y")
        self.z = z or auto.get("z")
        self.from_ = from_ or auto.get("from_")
        self.to = to or auto.get("to")
        self.domain = domain or auto.get("domain") or auto.get("litho")
        self.litho = litho or auto.get("litho")
        reserved = {self.hole, self.x, self.y, self.z, self.from_, self.to, self.domain, self.litho}
        self.variables = [v for v in (variables or auto["variables"]) if v not in reserved]
        up = [v.upper() for v in self.variables]
        self.primary = primary or (self.variables[up.index("FE")] if "FE" in up else self.variables[0])
        self.cfg = make_config(config)
        self.title = title or "Análise exploratória de dados para estimativa de recursos"
        self.results = {}

    @classmethod
    def from_tables(cls, collar, survey=None, litho=None, assay=None, cols=None, domain_map=None, dh_config=None, **kw):
        """Cria a análise a partir das tabelas Collar, Survey, Litologia e Assay.

        ``domain_map`` converte código de litologia em domínio, ex. {"HF": "HEMATITA", "IF": "ITABIRITO"}.
        Litologia mapeada para "-" fica fora da análise.
        """
        from .drillhole import build_samples
        if assay is None:
            raise ValueError("A tabela de assay é obrigatória")
        df, rep = build_samples(collar, survey, litho, assay, cols, domain_map, dh_config)
        kw.setdefault("title", "Análise exploratória de dados para estimativa de recursos")
        return cls(df, hole="HOLEID", x="X", y="Y", z="Z", from_="FROM", to="TO", domain="DOMINIO", litho="LITO",
                   drillhole_report=rep, **kw)

    # ------------------------------------------------------------------ etapas
    def run(self, progress=None):
        say = progress or (lambda m: None)
        cfg = self.cfg
        R = self.results
        R["mapping"] = {"hole": self.hole, "x": self.x, "y": self.y, "z": self.z, "from": self.from_,
                        "to": self.to, "domain": self.domain, "litho": self.litho,
                        "variables": self.variables, "primary": self.primary}
        say("Limpando códigos de sem dado e valores abaixo do LD")
        df, R["sentinels"] = apply_sentinels(self.df_in, self.variables, cfg["sentinels"], cfg["ld_negative_max"])
        R["n_rows"] = len(df)
        R["n_holes"] = int(df[self.hole].nunique()) if self.hole else None

        say("Consistência do banco")
        R["missing"] = qaqc.missing_table(df, self.variables)
        R["duplicates"] = qaqc.duplicates(df, self.hole, self.from_)
        R["intervals"] = qaqc.intervals(df.drop(index=R["duplicates"]["exact_idx"]), self.hole, self.from_,
                                        self.to, cfg["gap_tol"])
        R["ranges"], range_idx = qaqc.ranges(df, self.variables)
        R["closure"] = qaqc.closure(df, self.variables, cfg["closure_factors"], cfg["closure_range"], self.domain)
        R["dup_coords"] = qaqc.duplicate_coordinates(df, self.x, self.y, self.z, self.variables)
        R["lengths"] = qaqc.sample_lengths(df, self.from_, self.to, self.variables)

        # Banco validado: tira duplicatas, intervalos inválidos e sobrepostos; anula valores fora do limite.
        drop = set(R["duplicates"]["exact_idx"])
        if R["intervals"]:
            drop |= set(R["intervals"]["invalid_idx"])
            drop |= {o["idx"] for o in R["intervals"]["overlap_list"]}
        clean = df.drop(index=sorted(drop))
        for row in R["ranges"]:
            v = row["variable"]
            bad = (clean[v] < row["min_allowed"]) | (clean[v] > row["max_allowed"])
            clean.loc[bad, v] = np.nan
        if not self.domain:
            clean["_DOM"] = "TODOS"
            self.domain = "_DOM"
        clean[self.domain] = clean[self.domain].astype(str)
        excl = clean[self.domain].isin([str(d) for d in cfg["exclude_domains"]])
        R["n_excluded_domain"] = int(excl.sum())
        clean = clean[~excl]
        self.clean = clean
        R["n_removed"] = len(drop)
        if self.dh is not None:
            R["drillhole"] = self.dh

        # Comprimento de amostra x teor dentro de cada domínio
        if R["lengths"]:
            Ls = (clean[self.to] - clean[self.from_])
            within = {}
            for d, g in clean.groupby(self.domain):
                L = Ls.loc[g.index]
                for v in self.variables:
                    ok = L.notna() & g[v].notna()
                    if ok.sum() > 30 and L[ok].std() > 0 and g[v][ok].std() > 0:
                        within.setdefault(v, {})[d] = float(np.corrcoef(L[ok], g[v][ok])[0, 1])
            R["lengths"]["corr_within_domain"] = within

        say("Compositagem best-fit")
        if self.from_ and self.to:
            Lc = cfg["composite_length"] or R["lengths"]["mode"]
            comp = composite.best_fit(clean, self.hole, self.from_, self.to, self.x, self.y, self.z,
                                      self.variables, self.domain, Lc, cfg["composite_min_coverage"], cfg["gap_tol"])
            R["composite"] = {"length": float(Lc), "n": len(comp),
                              "conservation": composite.metal_conservation(clean, comp, self.from_, self.to, self.variables),
                              "length_min": float(comp["LENGTH"].min()), "length_max": float(comp["LENGTH"].max())}
        else:
            comp = pd.DataFrame({"HOLEID": clean[self.hole] if self.hole else np.arange(len(clean)),
                                 "X": clean[self.x], "Y": clean[self.y], "Z": clean[self.z], "LENGTH": 1.0,
                                 "DOMAIN": clean[self.domain]})
            for v in self.variables:
                comp[v] = clean[v].to_numpy()
            R["composite"] = None
        self.comp = comp
        domains = sorted(comp["DOMAIN"].astype(str).unique())
        R["domains"] = domains

        say("Espaçamento entre furos")
        sp = spatial.spacing(clean, self.hole, self.x, self.y, self.z)
        R["spacing"] = {k: v for k, v in sp.items() if k != "nn"} if sp else None
        self._nn = sp["nn"] if sp else None
        s_med = sp["median"] if sp else None

        say("Desagrupamento por domínio")
        comp["W"] = 1.0
        R["decluster"] = {}
        for d in domains:
            m = comp["DOMAIN"] == d
            if m.sum() < 20 or comp.loc[m, self.primary].notna().sum() < 20:
                continue
            res = decluster.decluster(comp.loc[m, "X"], comp.loc[m, "Y"], comp.loc[m, "Z"],
                                      comp.loc[m, self.primary], s_med, cfg["decluster_ncell"],
                                      cfg["decluster_offsets"], cfg["decluster_zratio"])
            comp.loc[m, "W"] = res.pop("weights")
            R["decluster"][d] = res

        say("Estatística descritiva")
        R["stats"] = {"raw": {}, "comp": {}, "decl": {}}
        Lraw = (clean[self.to] - clean[self.from_]) if (self.from_ and self.to) else None
        for d in domains + ["TODOS"]:
            mr = (clean[self.domain] == d) if d != "TODOS" else pd.Series(True, index=clean.index)
            mc = (comp["DOMAIN"] == d) if d != "TODOS" else pd.Series(True, index=comp.index)
            for key in R["stats"]:
                R["stats"][key][d] = {}
            for v in self.variables:
                R["stats"]["raw"][d][v] = stats.describe(clean.loc[mr, v], None if Lraw is None else Lraw[mr])
                R["stats"]["comp"][d][v] = stats.describe(comp.loc[mc, v])
                R["stats"]["decl"][d][v] = stats.describe(comp.loc[mc, v], comp.loc[mc, "W"])

        say("Correlações")
        R["corr"] = {"pearson": stats.correlation(comp, self.variables).tolist(),
                     "spearman": stats.correlation(comp, self.variables, "spearman").tolist(),
                     "by_domain": {d: stats.correlation(comp[comp.DOMAIN == d], self.variables).tolist()
                                   for d in domains}}

        say("Valores extremos")
        R["outliers"] = {}
        for d in domains:
            R["outliers"][d] = {}
            sub = comp[comp.DOMAIN == d]
            for v in self.variables:
                R["outliers"][d][v] = outliers.analyse(sub[v].to_numpy(float), None, cfg)

        say("Swath plots")
        dz_min = 2 * R["composite"]["length"] if R["composite"] else None
        R["swath"] = {}
        for d in domains:
            sub = comp[comp.DOMAIN == d]
            R["swath"][d] = {}
            for v in self.variables:
                R["swath"][d][v] = {ax: spatial.swath(sub[ax], sub[v], sub["W"], cfg["swath_n"],
                                                      (s_med if ax != "Z" else dz_min))
                                    for ax in ("X", "Y", "Z")}

        say("Contatos entre domínios")
        R["contacts"] = {}
        if self.from_ and self.to and len(domains) > 1:
            for v in self.variables:
                R["contacts"][v] = spatial.contacts(comp, "HOLEID", "FROM", "TO", "DOMAIN", v,
                                                    cfg["contact_max_dist"], cfg["contact_bin"], cfg["gap_tol"])

        say("Variografia experimental")
        self._variography(domains, s_med)

        say("Checklist de validação")
        self._checks()
        return self

    def _variography(self, domains, s_med):
        cfg = self.cfg
        R = self.results
        comp = self.comp
        lag = cfg["vario_lag"] or (round(s_med / 2.0, 1) if s_med else max(np.ptp(comp.X), np.ptp(comp.Y)) / 20)
        dh_lag = R["composite"]["length"] if R["composite"] else lag / 10
        R["vario_params"] = {"lag": lag, "nlags": cfg["vario_nlags"], "dh_lag": dh_lag, "dh_nlags": 20,
                             "ang_tol": cfg["vario_ang_tol"], "dip_tol": cfg["vario_dip_tol"],
                             "bandwidth": cfg["vario_bandwidth"] or 2 * lag, "azimuths": cfg["vario_azimuths"]}
        R["vario"], R["vario_fit"] = {}, {}
        for d in domains:
            sub = comp[comp.DOMAIN == d]
            if len(sub) < cfg["min_samples_domain"]:
                continue
            # Acima do limite, sorteia furos inteiros (um a cada "stride"), para não quebrar o down-hole.
            stride = max(1, math.ceil(len(sub) / cfg["vario_max_pairs_samples"]))
            if stride > 1:
                keep = pd.unique(sub["HOLEID"])[::stride]
                sub = sub[sub["HOLEID"].isin(keep)]
            ex = variogram.experimental(sub.X, sub.Y, sub.Z, sub.HOLEID, sub[self.variables].to_numpy(float),
                                        self.variables, lag, cfg["vario_nlags"], cfg["vario_lag_tol"],
                                        cfg["vario_azimuths"], cfg["vario_ang_tol"], cfg["vario_bandwidth"],
                                        cfg["vario_dip_tol"], dh_lag, 20)
            ex["stride"] = stride
            R["vario"][d] = ex
            R["vario_fit"][d] = {}
            for v in self.variables:
                var = R["stats"]["decl"][d][v].get("var")
                dh = ex["DH"][v]
                fit_dh = variogram.fit_spherical(dh["h"], dh["gamma"], dh["npairs"])
                nug = fit_dh["nugget"] if fit_dh else None
                om = ex["OMNI"][v]
                fit_om = variogram.fit_spherical(om["h"], om["gamma"], om["npairs"], nugget=nug)
                dirs = {}
                for az in cfg["vario_azimuths"]:
                    key = f"AZ{int(az) if float(az).is_integer() else az}"
                    e = ex[key][v]
                    dirs[key] = variogram.fit_spherical(e["h"], e["gamma"], e["npairs"], nugget=nug)
                R["vario_fit"][d][v] = {"downhole": fit_dh, "omni": fit_om, "directional": dirs, "variance": var}

    # ---------------------------------------------------------------- checklist
    def _checks(self):
        cfg = self.cfg
        R = self.results
        C = []
        if self.dh is not None:
            from .drillhole import checks as dh_checks
            C.extend(dh_checks(self.dh, _f))

        def add(cat, item, status, detail, rec=""):
            C.append({"categoria": cat, "item": item, "status": status, "detalhe": detail, "recomendacao": rec})

        miss_roles = [r for r in ("hole", "x", "y", "z") if not getattr(self, r)]
        if miss_roles:
            add("Banco", "Colunas obrigatórias", CRITICO, "Faltam: " + ", ".join(miss_roles),
                "Mapear furo e coordenadas X, Y, Z das amostras (desurvey feito).")
        else:
            extra = "" if (self.from_ and self.to) else " Sem FROM/TO: compositagem e contatos ficam de fora."
            add("Banco", "Colunas obrigatórias", OK if not extra else ATENCAO,
                f"{R['n_rows']} amostras, {R['n_holes']} furos, {len(self.variables)} variáveis.{extra}")

        d = R["duplicates"]
        st = OK if d["exact"] == 0 and d["same_from"] == 0 else ATENCAO
        add("Banco", "Registros duplicados", st,
            f"{_pl(d['exact'], 'linha idêntica', 'linhas idênticas')} e {_pl(d['same_from'], 'com', 'com')} mesmo furo e FROM.",
            "Linhas idênticas foram removidas na análise. Mesmo furo e FROM com teores diferentes pede conferência no laboratório."
            if st != OK else "")

        iv = R["intervals"]
        if iv:
            add("Banco", "Intervalos com FROM >= TO", CRITICO if iv["invalid"] else OK,
                f"{_pl(iv['invalid'], 'intervalo', 'intervalos')} com comprimento nulo ou negativo.",
                "Corrigir no banco de origem antes de compositar." if iv["invalid"] else "")
            add("Banco", "Sobreposição de intervalos", CRITICO if iv["overlaps"] else OK,
                _pl(iv['overlaps'], 'sobreposição', 'sobreposições') + (" em " + ", ".join(sorted({o['hole'] for o in iv['overlap_list']})) if iv["overlaps"] else "") + ".",
                "Sobreposição duplica metal na compositagem. Corrigir antes de estimar." if iv["overlaps"] else "")
            st = OK if iv["gap_pct"] < cfg["gap_warn"] else ATENCAO
            add("Banco", "Lacunas de amostragem", st,
                f"{_pl(iv['gaps'], 'lacuna', 'lacunas')} somando {_f(iv['gap_length'],1)} m ({_f(iv['gap_pct'],2)}% do comprimento amostrado).",
                "Verificar se são trechos sem recuperação, não amostrados ou amostras perdidas. Lacuna não é teor zero."
                if iv["gaps"] else "")

        sent = [s for s in R["sentinels"] if s["sentinels"] or s["below_ld"] or s["other_negative"] or s["non_numeric"]]
        if sent:
            txt = "; ".join(f"{s['variable']}: {_pl(s['sentinels'], 'código', 'códigos')} de sem dado, {s['below_ld']} abaixo do LD"
                            + (f", {s['other_negative']} negativos sem padrão" if s["other_negative"] else "")
                            for s in sent)
            add("Banco", "Códigos especiais e limite de detecção", ATENCAO, txt + ".",
                "Códigos (-99, -999...) viraram ausente; valores abaixo do LD foram substituídos por LD/2. Confirmar a convenção do laboratório.")
        else:
            add("Banco", "Códigos especiais e limite de detecção", OK, "Nenhum código especial encontrado.")

        worst = max(R["missing"], key=lambda r: r["missing_pct"])
        bad = [r for r in R["missing"] if r["missing_pct"] >= cfg["missing_warn"]]
        st = OK if not bad else (CRITICO if worst["missing_pct"] >= cfg["missing_crit"] else ATENCAO)
        add("Banco", "Valores ausentes", st,
            "; ".join(f"{r['variable']} {_f(r['missing_pct'],1)}%" for r in R["missing"]) + ".",
            "Variável com muita falha não deve ser estimada com o mesmo plano de busca das demais; avaliar cokrigagem ou regressão."
            if st != OK else "")

        out = [r for r in R["ranges"] if r["n_out"]]
        add("Banco", "Limites físicos", CRITICO if out else OK,
            "; ".join(f"{r['variable']}: {_pl(r['n_out'], 'valor', 'valores')} fora de [{_f(r['min_allowed'],1)}; {_f(r['max_allowed'],1)}] ({', '.join(_f(x) for x in r['values'][:5])})" for r in out) + "."
            if out else "Todos os teores dentro dos limites físicos.",
            "Valores impossíveis foram anulados na análise. Corrigir na origem (provável erro de digitação)." if out else "")

        cl = R["closure"]
        if cl:
            st = OK if cl["pct_out"] < cfg["closure_warn"] else (CRITICO if cl["pct_out"] >= cfg["closure_crit"] else ATENCAO)
            lo, hi = cl["range"]
            add("Banco", "Fechamento químico", st,
                f"{cl['n_out']} de {cl['n_valid']} amostras ({_f(cl['pct_out'],1)}%) fora de {_f(lo,0)}-{_f(hi,0)}%. Soma média {_f(cl['mean_total'])}%. Óxidos: {', '.join(cl['variables'])}."
                + (" Fora da faixa por domínio: " + "; ".join(f"{d} {_f(b['pct_out'],1)}% (soma média {_f(b['mean'])}%)" for d, b in sorted(cl["by_domain"].items(), key=lambda kv: -kv[1]["pct_out"])) + "." if cl.get("by_domain") else ""),
                "Separar erro de laboratório de litologia com componentes não analisados (K2O, MgO no filito, por exemplo)."
                if cl["n_out"] else "")

        dc = R["dup_coords"]
        if dc.get("n"):
            add("Banco", "Coordenadas repetidas", ATENCAO if dc.get("conflicting") else OK,
                f"{dc['n']} amostras com XYZ repetido, {dc.get('conflicting', 0)} com teores diferentes.",
                "Furos gêmeos ou erro de desurvey. Na krigagem, pontos coincidentes tornam o sistema singular.")

        L = R["lengths"]
        if L:
            within = L.get("corr_within_domain", {})
            strong = [(v, d, r) for v, dd in within.items() for d, r in dd.items() if abs(r) >= cfg["length_grade_corr_warn"]]
            add("Suporte", "Comprimento de amostra", ATENCAO if strong else OK,
                f"Comprimentos de {_f(L['min'])} a {_f(L['max'])} m, moda {_f(L['mode'])} m ({_f(L['pct_mode'],0)}% das amostras)."
                + (" Correlação comprimento x teor dentro do domínio: " + "; ".join(f"{v} em {d} r = {_f(r)}" for v, d, r in strong) + "." if strong else ""),
                "Comprimento correlacionado com teor indica protocolo diferente por tipo de material; compositar é obrigatório."
                if strong else "Compositar no comprimento da moda.")

        cp = R["composite"]
        if cp:
            worst = max(cp["conservation"], key=lambda r: abs(r["diff_pct"]) if math.isfinite(r["diff_pct"]) else 0)
            st = OK if abs(worst["diff_pct"]) <= cfg["metal_conservation_tol"] else ATENCAO
            add("Suporte", "Compositagem best-fit", st,
                f"{cp['n']} compostos de {_f(cp['length'])} m nominais (efetivos de {_f(cp['length_min'])} a {_f(cp['length_max'])} m). Maior diferença de média ponderada: {worst['variable']} {_f(worst['diff_pct'],3)}%.",
                "" if st == OK else "Diferença acima da tolerância: conferir lacunas e cobertura mínima dos compostos.")

        for d in R["domains"]:
            n = R["stats"]["comp"][d][self.primary].get("n", 0)
            st = CRITICO if n < cfg["min_samples_domain"] else (ATENCAO if n < cfg["warn_samples_domain"] else OK)
            add("Domínios", f"Amostras no domínio {d}", st, f"{n} compostos com {self.primary}.",
                "Poucos dados para variografia própria; agrupar com domínio semelhante ou usar variograma emprestado com justificativa."
                if st != OK else "")

        for d in R["domains"]:
            for v in self.variables:
                s = R["stats"]["comp"][d][v]
                if not s.get("n"):
                    continue
                cv = s["cv"]
                if not math.isfinite(cv):
                    continue
                if cv >= cfg["cv_crit"]:
                    add("Distribuição", f"CV de {v} em {d}", CRITICO, f"CV = {_f(cv)}.",
                        "Distribuição muito assimétrica para krigagem ordinária direta: revisar domínio, aplicar corte ou estimar por indicadoras/lognormal.")
                elif cv >= cfg["cv_warn"]:
                    add("Distribuição", f"CV de {v} em {d}", ATENCAO, f"CV = {_f(cv)}.",
                        "Possível mistura de populações. Ver histograma e gráfico de probabilidade antes de fechar o domínio.")

        caps = []
        for d, dd in R["outliers"].items():
            for v, o in dd.items():
                if o and o["needs_cap"]:
                    s = o["suggestion"]
                    caps.append(f"{v} em {d}: corte em {_f(s['cap'],3)} (P{_f(s['percentile'],1)}), {s['n_capped']} compostos, perda de {_f(s['metal_loss_pct'],1)}% do metal, CV {_f(s['cv_before'])} -> {_f(s['cv_after'])} ({'; '.join(o['reasons'])})")
        add("Distribuição", "Valores extremos (análise de decis de Parrish)", ATENCAO if caps else OK,
            ". ".join(caps) + "." if caps else "Nenhuma variável pede corte pelos critérios de Parrish.",
            "Os cortes sugeridos são ponto de partida. Confirmar no gráfico de probabilidade e checar se os extremos formam corpo contínuo (aí é subdomínio, não corte)."
            if caps else "")

        for d, res in R["decluster"].items():
            st = ATENCAO if abs(res["diff_pct"]) >= cfg["cluster_warn"] else OK
            add("Agrupamento", f"Desagrupamento em {d}", st,
                f"{self.primary}: média simples {_f(res['naive'])}, desagrupada {_f(res['declustered_mean'])} ({_f(res['diff_pct'],1)}%), célula de {_f(res['best_size'],0)} m"
                + (" (no limite da faixa testada)" if res["at_edge"] else "") + ".",
                "A malha está adensada em zona " + ("rica" if res["mode"] == "min" else "pobre" if res["mode"] == "max" else "sem viés claro")
                + ". Usar a média e o histograma desagrupados como referência de validação (swath e média global)." if st != OK else "")

        trends = []
        for d, dd in R["swath"].items():
            for ax, sw in dd.get(self.primary, {}).items():
                if sw and sw["trend"] and sw["trend"]["r2"] >= cfg["trend_r2_warn"] and sw["trend"]["change_pct"] >= cfg["trend_change_warn"]:
                    trends.append(f"{d} em {ax} (R² = {_f(sw['trend']['r2'])}, variação de {_f(sw['trend']['change_pct'],0)}%)")
        add("Estacionaridade", f"Tendência de {self.primary} (swath)", ATENCAO if trends else OK,
            "Tendência linear em " + "; ".join(trends) + "." if trends else "Sem tendência linear forte nas três direções.",
            "Com tendência forte, usar vizinhança local menor, krigagem com deriva ou subdividir o domínio." if trends else "")

        cts = R["contacts"].get(self.primary, [])
        for c in cts:
            add("Domínios", f"Contato {c['pair'][0]} x {c['pair'][1]}", OK,
                f"{self.primary}: salto de {_f(c['jump'])} no contato contra gradiente de {_f(c['gradient'])} nas bordas; contato {c['kind']} ({c['n']} compostos).",
                {"abrupto": "Tratar como contato rígido (hard) na estimativa.",
                 "gradacional": "Contato gradacional: avaliar contato flexível (soft) com faixa de compartilhamento de amostras.",
                 }.get(c["kind"], "Poucos compostos longe do contato para classificar. Decidir pela geologia."))

        sp = R["spacing"]
        for d, fits in R["vario_fit"].items():
            f = fits.get(self.primary)
            if not f or not f["downhole"]:
                continue
            fd, fo = f["downhole"], f["omni"]
            msgs, st = [], OK
            if fd["rel_nugget"] >= cfg["nugget_warn"]:
                st = ATENCAO
                msgs.append("efeito pepita alto")
            first = R["vario"][d]["OMNI"][self.primary]["npairs"]
            if first and first[0] < 30:
                st = ATENCAO
                msgs.append("menos de 30 pares no primeiro lag horizontal")
            if fo and sp and fo["range"] < sp["median"]:
                st = ATENCAO
                msgs.append("alcance horizontal menor que o espaçamento típico")
            add("Continuidade", f"Variograma de {self.primary} em {d}", st,
                f"Pepita relativa {_f(fd['rel_nugget']*100,0)}% (down-hole), alcance down-hole {_f(fd['range'],1)} m"
                + (f", alcance horizontal {_f(fo['range'],0)} m" if fo else "") + ". Ajuste preliminar, uma estrutura esférica."
                + (" Pontos: " + ", ".join(msgs) + "." if msgs else ""),
                "Pepita alta aumenta suavização e viés condicional; ancorar no variograma down-hole e revisar o protocolo de amostragem."
                if "efeito pepita alto" in msgs else ("Espaçamento atual pode não suportar recurso Medido; avaliar adensamento." if msgs else ""))

        if sp:
            add("Continuidade", "Espaçamento entre furos", OK,
                f"Distância ao furo mais próximo: mediana {_f(sp['median'],0)} m (P10 {_f(sp['p10'],0)} m, P90 {_f(sp['p90'],0)} m), {sp['n_holes']} furos.")

        R["checks"] = C
        nc = sum(c["status"] == CRITICO for c in C)
        na = sum(c["status"] == ATENCAO for c in C)
        if nc:
            verdict = "NÃO APTO"
            text = (f"{nc} itens críticos precisam" if nc > 1 else "1 item crítico precisa") + " ser corrigido no banco antes da estimativa."
            text = text.replace("precisam ser corrigido", "precisam ser corrigidos")
        elif na:
            verdict = "APTO COM RESSALVAS"
            text = "Sem item crítico. " + (f"{na} pontos de atenção devem" if na > 1 else "1 ponto de atenção deve") + " ser tratados ou justificados no relatório do CP."
            text = text.replace("deve ser tratados ou justificados", "deve ser tratado ou justificado")
        else:
            verdict, text = "APTO", "O banco passou em todos os critérios configurados."
        R["verdict"] = {"status": verdict, "text": text, "n_crit": nc, "n_warn": na, "n_ok": len(C) - nc - na}

    # ------------------------------------------------------------- saídas
    def summary(self):
        v = self.results["verdict"]
        return f"{v['status']}: {v['text']}"

    def checks_table(self):
        return pd.DataFrame(self.results["checks"])

    def stats_table(self, kind="decl"):
        rows = []
        for d, dd in self.results["stats"][kind].items():
            for v, s in dd.items():
                rows.append({"dominio": d, "variavel": v, **s})
        return pd.DataFrame(rows)

    def report_html(self, path="relatorio_eda.html"):
        from .report import write_html
        return write_html(self, path)

    def report_docx(self, path="relatorio_eda.docx"):
        from .report import write_docx
        return write_docx(self, path)

    def export_excel(self, path="geoeda_resultados.xlsx"):
        with pd.ExcelWriter(path) as xw:
            self.checks_table().to_excel(xw, sheet_name="Checklist", index=False)
            self.stats_table("raw").to_excel(xw, sheet_name="Estat_amostras", index=False)
            self.stats_table("comp").to_excel(xw, sheet_name="Estat_compostos", index=False)
            self.stats_table("decl").to_excel(xw, sheet_name="Estat_desagrupada", index=False)
            self.comp.to_excel(xw, sheet_name="Compostos", index=False)
        return path
