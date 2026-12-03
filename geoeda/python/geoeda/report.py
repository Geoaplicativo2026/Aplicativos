"""Relatório de validação em HTML (autocontido) e DOCX."""

import base64
import datetime as _dt
import html
import io
import math

import matplotlib.pyplot as plt

from . import plots
from .core import ATENCAO, CRITICO, OK, _f, _pl

STATUS_CLASS = {OK: "ok", ATENCAO: "warn", CRITICO: "crit"}
VERDICT_CLASS = {"APTO": "ok", "APTO COM RESSALVAS": "warn", "NÃO APTO": "crit"}


def _png(fig, dpi=160):
    if fig is None:
        return None
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, bbox_inches="tight")
    plt.close(fig)
    return buf.getvalue()


def recommendations(eda):
    R = eda.results
    rec = []
    crit = [c for c in R["checks"] if c["status"] == CRITICO and c["categoria"] in ("Furos", "Banco")]
    if crit:
        rec.append("Corrigir no banco de origem, antes de qualquer estimativa: "
                   + "; ".join(c["item"] + " (" + c["detalhe"].rstrip(".") + ")" for c in crit) + ".")
    if R["composite"]:
        rec.append(f"Compositar em {_f(R['composite']['length'])} m pelo método best-fit, quebrando os compostos nos "
                   "contatos de domínio. A média ponderada dos compostos reproduziu a das amostras dentro da tolerância."
                   if all(abs(c["diff_pct"]) <= eda.cfg["metal_conservation_tol"] for c in R["composite"]["conservation"]
                          if math.isfinite(c["diff_pct"])) else
                   f"Compositar em {_f(R['composite']['length'])} m (best-fit) e revisar a cobertura mínima, porque a média "
                   "dos compostos não reproduziu a das amostras.")
    caps = [(d, v, o["suggestion"]) for d, dd in R["outliers"].items() for v, o in dd.items() if o and o["needs_cap"]]
    if caps:
        rec.append("Corte de teores altos como ponto de partida: "
                   + "; ".join(f"{v} em {d} = {_f(s['cap'], 3)}" for d, v, s in caps)
                   + ". Antes de fechar, ver no mapa se os valores cortados estão agrupados; se estiverem, o caminho é subdomínio.")
    if R["decluster"]:
        rec.append(f"Usar a média desagrupada de {eda.primary} como referência na validação do modelo (swath e "
                   "comparação global): " + "; ".join(f"{d} {_f(r['declustered_mean'])}" for d, r in R["decluster"].items()) + ".")
    cts = R["contacts"].get(eda.primary, [])
    hard = [f"{c['pair'][0]}/{c['pair'][1]}" for c in cts if c["kind"] == "abrupto"]
    soft = [f"{c['pair'][0]}/{c['pair'][1]}" for c in cts if c["kind"] == "gradacional"]
    if hard:
        rec.append("Contatos rígidos (sem compartilhar amostras): " + ", ".join(hard) + ".")
    if soft:
        rec.append("Contatos gradacionais, candidatos a contato flexível: " + ", ".join(soft) + ".")
    for d, fits in R["vario_fit"].items():
        f = fits.get(eda.primary)
        if not f or not f["downhole"] or not f["omni"]:
            continue
        dirs = {k: v for k, v in f["directional"].items() if v}
        major = max(dirs.items(), key=lambda kv: kv[1]["range"]) if dirs else None
        minor = min(dirs.items(), key=lambda kv: kv[1]["range"]) if dirs else None
        txt = (f"Variograma inicial de {eda.primary} em {d}: pepita {_f(f['downhole']['nugget'], 3)} "
               f"({_f(f['downhole']['rel_nugget'] * 100, 0)}% do patamar no down-hole), alcance horizontal de "
               f"{_f(f['omni']['range'], 0)} m e vertical de {_f(f['downhole']['range'], 1)} m")
        if major and minor and major[0] != minor[0]:
            txt += (f"; maior alcance no azimute {major[0][2:]}° ({_f(major[1]['range'], 0)} m) e menor no "
                    f"{minor[0][2:]}° ({_f(minor[1]['range'], 0)} m)")
        rec.append(txt + ". Refinar a modelagem no software de estimativa; o ajuste aqui tem uma estrutura só.")
    tr = [c for c in R["checks"] if c["item"].startswith("Tendência") and c["status"] != OK]
    if tr:
        rec.append(tr[0]["detalhe"] + " " + tr[0]["recomendacao"])
    cl = [c for c in R["checks"] if c["item"] == "Fechamento químico" and c["status"] != OK]
    if cl:
        rec.append("Investigar o fechamento químico por lote de laboratório e por litologia antes de usar SiO2 calculado por diferença.")
    return rec


# --------------------------------------------------------------------- HTML
CSS = """
:root{--navy:#1B3A5C;--ok:#2E7D4F;--ok-bg:#E8F4EC;--warn:#9A6500;--warn-bg:#FFF4DC;--crit:#B3261E;--crit-bg:#FBE7E5;--line:#d7dce2}
*{box-sizing:border-box}
body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#1d232b;max-width:1050px;margin:0 auto;padding:28px 34px;line-height:1.45}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif;color:var(--navy);line-height:1.2}
h1{font-size:22pt;margin:0 0 4px}
h2{font-size:15pt;border-bottom:2px solid var(--navy);padding-bottom:4px;margin-top:34px}
h3{font-size:12pt;margin-top:22px}
.meta{color:#5a6573;font-size:10pt}
table{border-collapse:collapse;width:100%;margin:10px 0 16px;font-size:9.5pt}
th{background:var(--navy);color:#fff;text-align:left;padding:5px 7px;font-weight:600}
td{padding:4px 7px;border-bottom:1px solid var(--line);vertical-align:top}
tr:nth-child(even) td{background:#f4f6f9}
td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:8.5pt;font-weight:700;white-space:nowrap}
.badge.ok{background:var(--ok-bg);color:var(--ok)}.badge.warn{background:var(--warn-bg);color:var(--warn)}.badge.crit{background:var(--crit-bg);color:var(--crit)}
.verdict{border-radius:8px;padding:16px 20px;margin:18px 0;border-left:8px solid}
.verdict.ok{background:var(--ok-bg);border-color:var(--ok)}.verdict.warn{background:var(--warn-bg);border-color:var(--warn)}.verdict.crit{background:var(--crit-bg);border-color:var(--crit)}
.verdict b{font-family:Georgia,serif;font-size:17pt;display:block;margin-bottom:4px}
.callout{border-left:5px solid var(--navy);background:#eef2f7;padding:8px 12px;margin:10px 0;font-size:10pt}
.callout.warn{border-color:var(--warn);background:var(--warn-bg)}
figure{margin:12px 0 20px;text-align:center;page-break-inside:avoid}
figure img{max-width:100%}
figcaption{font-size:9pt;color:#5a6573;margin-top:4px}
ol.toc{columns:2;font-size:10pt}
ol.rec li{margin-bottom:6px}
.small{font-size:9pt;color:#5a6573}
@media print{body{padding:0}h2{page-break-before:auto}.noprint{display:none}}
"""


class _Html:
    def __init__(self):
        self.parts = []
        self.fig_n = 0
        self.tab_n = 0

    def add(self, s):
        self.parts.append(s)

    def p(self, text):
        self.add(f"<p>{html.escape(text)}</p>")

    def fig(self, png, caption):
        if not png:
            return
        self.fig_n += 1
        b64 = base64.b64encode(png).decode()
        self.add(f'<figure><img src="data:image/png;base64,{b64}" alt="{html.escape(caption)}">'
                 f"<figcaption>Figura {self.fig_n}. {html.escape(caption)}</figcaption></figure>")

    def table(self, header, rows, caption=None, num_cols=()):
        self.tab_n += 1
        h = "".join(f"<th>{html.escape(str(c))}</th>" for c in header)
        body = []
        for r in rows:
            cells = []
            for j, c in enumerate(r):
                if isinstance(c, tuple) and c[0] == "__raw__":
                    cells.append(f"<td>{c[1]}</td>")
                else:
                    cls = ' class="num"' if j in num_cols else ""
                    cells.append(f"<td{cls}>{html.escape(str(c))}</td>")
            body.append("<tr>" + "".join(cells) + "</tr>")
        cap = f'<p class="small">Tabela {self.tab_n}. {html.escape(caption)}</p>' if caption else ""
        self.add(cap + f"<table><thead><tr>{h}</tr></thead><tbody>{''.join(body)}</tbody></table>")


def _badge(status):
    return ("__raw__", f'<span class="badge {STATUS_CLASS[status]}">{html.escape(status)}</span>')


def _stats_rows(eda, kind, d):
    rows = []
    for v in eda.variables:
        s = eda.results["stats"][kind][d][v]
        if not s.get("n"):
            continue
        rows.append([v, s["n"], _f(s["min"], 3), _f(s["q1"], 3), _f(s["median"], 3), _f(s["mean"], 3),
                     _f(s["q3"], 3), _f(s["max"], 3), _f(s["std"], 3), _f(s["cv"], 2), _f(s["skew"], 2)])
    return rows


STATS_HDR = ["Variável", "n", "Mín", "Q1", "Mediana", "Média", "Q3", "Máx", "Desv. pad.", "CV", "Assimetria"]


def write_html(eda, path):
    R = eda.results
    H = _Html()
    v0 = R["verdict"]
    now = _dt.datetime.now().strftime("%d/%m/%Y %H:%M")
    H.add(f"<h1>{html.escape(eda.title)}</h1>")
    H.add(f'<div class="meta">Gerado pelo GeoEDA em {now}. {R["n_rows"]} amostras, {R["n_holes"]} furos, '
          f'{len(R["domains"])} domínios, variável principal {html.escape(eda.primary)}.</div>')
    H.add(f'<div class="verdict {VERDICT_CLASS[v0["status"]]}"><b>{v0["status"]}</b>{html.escape(v0["text"])}'
          f'<div class="small" style="margin-top:6px">{v0["n_ok"]} itens OK, {v0["n_warn"]} de atenção, {v0["n_crit"]} críticos.</div></div>')
    sections = ["Checklist de validação", "Recomendações para a estimativa", "Banco de dados e consistência",
                "Suporte amostral e compositagem", "Estatística descritiva", "Valores extremos", "Correlações",
                "Distribuição espacial e desagrupamento", "Estacionaridade (swath)", "Contatos entre domínios",
                "Continuidade espacial (variografia)", "Parâmetros da análise"]
    H.add('<ol class="toc">' + "".join(f'<li><a href="#s{i + 1}">{s}</a></li>' for i, s in enumerate(sections)) + "</ol>")

    def sec(i):
        H.add(f'<h2 id="s{i}">{i}. {sections[i - 1]}</h2>')

    sec(1)
    H.table(["Categoria", "Item", "Situação", "Detalhe", "Recomendação"],
            [[c["categoria"], c["item"], _badge(c["status"]), c["detalhe"], c["recomendacao"]] for c in R["checks"]],
            "Resultado de cada critério de validação.")

    sec(2)
    H.add('<ol class="rec">' + "".join(f"<li>{html.escape(r)}</li>" for r in recommendations(eda)) + "</ol>")

    sec(3)
    m = R["mapping"]
    H.table(["Função", "Coluna"], [["Furo", m["hole"]], ["X / Y / Z", f"{m['x']} / {m['y']} / {m['z']}"],
                                   ["De / Até", f"{m['from']} / {m['to']}"], ["Domínio", m["domain"]],
                                   ["Litologia", m["litho"]], ["Variáveis", ", ".join(m["variables"])]],
            "Mapeamento de colunas usado.")
    H.table(["Variável", "Ausentes", "% ausente", "Códigos sem dado", "Abaixo do LD", "Outros negativos"],
            [[r["variable"], r["missing"], _f(r["missing_pct"], 2), s["sentinels"], s["below_ld"], s["other_negative"]]
             for r, s in zip(R["missing"], R["sentinels"])], "Valores ausentes e códigos especiais por variável.",
            num_cols=(1, 2, 3, 4, 5))
    dh = getattr(eda, "dh", None)
    if dh:
        H.add("<h3>Tabelas de furos</h3>")
        H.table(["Tabela", "Registros", "Observação"],
                [["Collar", dh["n_collar"], f"{_pl(len(dh['dup_collar']), 'furo repetido', 'furos repetidos')}, {len(dh['collar_no_assay'])} sem assay"],
                 ["Survey", dh["n_survey"], f"{_pl(len(dh['no_survey']), 'furo', 'furos')} sem survey, {_pl(len(dh['doglegs']), 'dogleg', 'doglegs')} acima do limite"],
                 ["Litologia", dh.get("n_litho", 0), (lambda q: f"{_pl(q['overlaps'], 'sobreposição', 'sobreposições')}, {_pl(q['gaps'], 'lacuna', 'lacunas')}")(dh["litho_qc"]) if dh.get("litho_qc") else "não carregada"],
                 ["Assay", R["n_rows"] + dh["n_orphan_assay_rows"], f"{_pl(dh['n_orphan_assay_rows'], 'amostra', 'amostras')} de furos fora do collar"]],
                "Resumo das tabelas de entrada. Desurvey por mínima curvatura; litologia atribuída pela maior sobreposição.", num_cols=(1,))
        codes = dh["litho_codes"]
        H.table(["Litologia", "Domínio", "Amostras"],
                [[k, dh["domain_map"].get(k, k), n] for k, n in sorted(codes.items(), key=lambda kv: -kv[1])],
                "Conversão de litologia em domínio. SEM_LITO e códigos marcados com - ficam fora da análise.", num_cols=(2,))
        H.fig(_png(plots.traces(eda)), "Bocas e traços dos furos em planta.")
    iv = R["intervals"]
    if iv:
        H.p(f"Foram encontrados {iv['invalid']} intervalos com FROM >= TO, {iv['overlaps']} sobreposições e "
            f"{iv['gaps']} lacunas ({_f(iv['gap_length'], 1)} m). Ao todo, {R['n_removed']} linhas saíram da análise "
            "(duplicatas, intervalos inválidos e sobrepostos). Valores fora do limite físico foram anulados, sem apagar a amostra.")
        if iv["overlap_list"]:
            H.table(["Furo", "FROM", "TO do intervalo anterior"],
                    [[o["hole"], _f(o["from"]), _f(o["prev_to"])] for o in iv["overlap_list"][:30]],
                    "Sobreposições (até 30).", num_cols=(1, 2))
    if R["closure"]:
        H.fig(_png(plots.closure(eda)), "Soma dos óxidos por domínio. A faixa verde é o fechamento aceito.")

    sec(4)
    L = R["lengths"]
    if L:
        H.p(f"Os comprimentos de amostra vão de {_f(L['min'])} a {_f(L['max'])} m, com moda em {_f(L['mode'])} m "
            f"({_f(L['pct_mode'], 0)}% das amostras). A compositagem usa a moda como comprimento nominal.")
        H.fig(_png(plots.sample_lengths(eda)), "Histograma dos comprimentos de amostra.")
    if R["composite"]:
        H.table(["Variável", "Média amostras (pond. comprimento)", "Média compostos", "Diferença (%)"],
                [[c["variable"], _f(c["mean_raw_lw"], 4), _f(c["mean_comp_lw"], 4), _f(c["diff_pct"], 3)]
                 for c in R["composite"]["conservation"]],
                "Conservação de metal na compositagem best-fit.", num_cols=(1, 2, 3))

    sec(5)
    H.add('<div class="callout">As tabelas de compostos desagrupados são a referência para validar o modelo. '
          "Média simples de dado agrupado em zona rica superestima o teor global.</div>")
    for d in R["domains"]:
        H.add(f"<h3>{html.escape(d)}</h3>")
        H.table(STATS_HDR, _stats_rows(eda, "decl", d), f"Compostos desagrupados, domínio {d}.", num_cols=range(1, 11))
        H.table(STATS_HDR, _stats_rows(eda, "comp", d), f"Compostos sem peso, domínio {d}.", num_cols=range(1, 11))
    for v in eda.variables:
        H.fig(_png(plots.histograms(eda, v)), f"Histogramas desagrupados de {v} por domínio (linha tracejada = média).")
        H.fig(_png(plots.probability(eda, v)), f"Gráfico de probabilidade de {v} por domínio.")
    H.fig(_png(plots.boxplots(eda)), "Box plots dos compostos por domínio.")

    sec(6)
    for d, dd in R["outliers"].items():
        rows = []
        for v, o in dd.items():
            if not o:
                continue
            s = o["suggestion"]
            rows.append([v, _f(o["deciles"][9]["metal_pct"], 1), _f(o["top_percentiles"][9]["metal_pct"], 1),
                         _f(o["deciles"][9]["mean"] / o["deciles"][8]["mean"] if o["deciles"][8]["mean"] else float("nan"), 2),
                         "sim" if o["needs_cap"] else "não",
                         _f(s["cap"], 3) if s else "-", _f(s["metal_loss_pct"], 1) if s else "-",
                         f"{_f(s['cv_before'])} -> {_f(s['cv_after'])}" if s else "-"])
        if rows:
            H.table(["Variável", "% metal decil 10", "% metal percentil 100", "Decil 10 / decil 9", "Corte?",
                     "Corte sugerido", "Perda de metal (%)", "CV antes -> depois"], rows,
                    f"Análise de decis de Parrish, domínio {d}.", num_cols=(1, 2, 3, 5, 6))

    sec(7)
    H.fig(_png(plots.correlation(eda, "pearson")), "Matriz de correlação de Pearson (compostos, todos os domínios).")
    H.fig(_png(plots.correlation(eda, "spearman")), "Matriz de correlação de Spearman.")
    H.fig(_png(plots.scatter_primary(eda)), f"Dispersão de {eda.primary} contra as demais variáveis, por domínio.")

    sec(8)
    sp = R["spacing"]
    if sp:
        H.p(f"Espaçamento entre furos (distância ao vizinho mais próximo em planta): mediana de {_f(sp['median'], 0)} m, "
            f"P10 de {_f(sp['p10'], 0)} m e P90 de {_f(sp['p90'], 0)} m.")
    H.fig(_png(plots.location(eda)), f"Localização dos dados e distribuição de {eda.primary}.")
    if R["decluster"]:
        H.fig(_png(plots.declustering(eda)), "Média desagrupada em função do tamanho da célula.")
        H.table(["Domínio", "Média simples", "Média desagrupada", "Diferença (%)", "Célula (m)"],
                [[d, _f(r["naive"]), _f(r["declustered_mean"]), _f(r["diff_pct"], 2), _f(r["best_size"], 0)]
                 for d, r in R["decluster"].items()], f"Desagrupamento de {eda.primary}.", num_cols=(1, 2, 3, 4))

    sec(9)
    for d in R["domains"]:
        if eda.primary in R["swath"].get(d, {}):
            H.fig(_png(plots.swath(eda, d)), f"Swath de {eda.primary} em {d}: média simples e desagrupada por fatia.")

    sec(10)
    fig = plots.contacts(eda)
    if fig:
        H.fig(_png(fig), f"Teor médio de {eda.primary} em função da distância ao contato, medida ao longo do furo.")
        H.table(["Contato", "Compostos", "Salto no contato", "Gradiente nas bordas", "Tipo"],
                [[" x ".join(c["pair"]), c["n"], _f(c["jump"]), _f(c["gradient"]), c["kind"]]
                 for c in R["contacts"][eda.primary]], num_cols=(1, 2, 3))
    else:
        H.p("Sem contatos suficientes entre domínios para análise.")

    sec(11)
    vp = R["vario_params"]
    H.p(f"Lag horizontal de {_f(vp['lag'], 1)} m ({vp['nlags']} lags), tolerância angular de {_f(vp['ang_tol'], 1)}°, "
        f"largura de banda de {_f(vp['bandwidth'], 0)} m e mergulho de até {_f(vp['dip_tol'], 0)}° para pares horizontais. "
        f"O down-hole usa lag igual ao comprimento do composto ({_f(vp['dh_lag'], 2)} m). O ajuste é preliminar: pepita "
        "ancorada no down-hole e uma estrutura esférica, com peso N/h para valorizar os primeiros lags.")
    rows = []
    for d, fits in R["vario_fit"].items():
        for v, f in fits.items():
            fd, fo = f["downhole"], f["omni"]
            rows.append([d, v, _f(f["variance"], 4), _f(fd["nugget"], 4) if fd else "-",
                         _f(fd["rel_nugget"] * 100, 0) if fd else "-", _f(fd["range"], 1) if fd else "-",
                         _f(fo["sill"], 4) if fo else "-", _f(fo["range"], 0) if fo else "-"])
    H.table(["Domínio", "Variável", "Variância", "Pepita", "Pepita (%)", "Alcance DH (m)", "Contribuição C", "Alcance horiz. (m)"],
            rows, "Parâmetros preliminares de variograma.", num_cols=(2, 3, 4, 5, 6, 7))
    for d in R["vario"]:
        H.fig(_png(plots.variograms(eda, d)), f"Variogramas experimentais de {eda.primary} em {d}. Números = pares por lag.")

    sec(12)
    cfg_rows = [[k, str(v)] for k, v in eda.cfg.items() if k not in ("closure_factors",)]
    H.table(["Parâmetro", "Valor"], cfg_rows, "Configuração usada nesta análise.")
    H.add('<p class="small">Referências de método: Isaaks & Srivastava (1989); Journel & Huijbregts (1978); '
          "Deutsch & Journel (1998), GSLIB; Parrish (1997), Geologist's Gordian knot: to cut or not to cut; "
          "Rossi & Deutsch (2014), Mineral Resource Estimation; Abzalov (2016), Applied Mining Geology.</p>")

    doc = (f'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>{html.escape(eda.title)}</title>'
           f"<style>{CSS}</style></head><body>{''.join(H.parts)}</body></html>")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(doc)
    return path


# --------------------------------------------------------------------- DOCX
def write_docx(eda, path):
    try:
        from docx import Document
        from docx.enum.text import WD_ALIGN_PARAGRAPH
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn
        from docx.shared import Cm, Pt, RGBColor
    except ImportError as exc:  # pragma: no cover
        raise ImportError("Instale python-docx: pip install python-docx") from exc

    R = eda.results
    navy = RGBColor(0x1B, 0x3A, 0x5C)
    doc = Document()
    for s in doc.sections:
        s.left_margin = s.right_margin = Cm(2.2)
        s.top_margin = s.bottom_margin = Cm(2.0)
    st = doc.styles["Normal"]
    st.font.name = "Calibri"
    st.font.size = Pt(10.5)
    for lvl, size in ((1, 15), (2, 12.5), (3, 11)):
        hs = doc.styles[f"Heading {lvl}"]
        hs.font.name = "Georgia"
        hs.font.size = Pt(size)
        hs.font.color.rgb = navy
        hs.font.bold = True
        rpr = hs.element.get_or_add_rPr()
        fonts = rpr.find(qn("w:rFonts"))
        if fonts is None:
            fonts = OxmlElement("w:rFonts")
            rpr.append(fonts)
        for a in ("w:ascii", "w:hAnsi", "w:cs"):
            fonts.set(qn(a), "Georgia")

    def shade(cell, hexcolor):
        tcpr = cell._tc.get_or_add_tcPr()
        sh = OxmlElement("w:shd")
        sh.set(qn("w:val"), "clear")
        sh.set(qn("w:color"), "auto")
        sh.set(qn("w:fill"), hexcolor)
        tcpr.append(sh)

    def table(header, rows, widths=None):
        t = doc.add_table(rows=1, cols=len(header))
        t.style = "Table Grid"
        for j, h in enumerate(header):
            c = t.rows[0].cells[j]
            c.text = ""
            run = c.paragraphs[0].add_run(str(h))
            run.bold = True
            run.font.size = Pt(8.5)
            run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            shade(c, "1B3A5C")
        for i, r in enumerate(rows):
            cells = t.add_row().cells
            for j, val in enumerate(r):
                cells[j].text = ""
                run = cells[j].paragraphs[0].add_run(str(val))
                run.font.size = Pt(8.5)
                if i % 2 == 1:
                    shade(cells[j], "F1F4F8")
        if widths:
            for row in t.rows:
                for j, w in enumerate(widths):
                    row.cells[j].width = Cm(w)
        doc.add_paragraph()
        return t

    fig_n = [0]

    def figure(png, caption, width=16):
        if not png:
            return
        fig_n[0] += 1
        doc.add_picture(io.BytesIO(png), width=Cm(width))
        doc.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
        p = doc.add_paragraph(f"Figura {fig_n[0]}. {caption}")
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.runs[0].font.size = Pt(8.5)
        p.runs[0].italic = True

    doc.add_heading(eda.title, 0).runs[0].font.color.rgb = navy
    v0 = R["verdict"]
    doc.add_paragraph(f"Gerado pelo GeoEDA em {_dt.datetime.now():%d/%m/%Y}. {R['n_rows']} amostras, "
                      f"{R['n_holes']} furos, {len(R['domains'])} domínios, variável principal {eda.primary}.")
    color = {"APTO": "E8F4EC", "APTO COM RESSALVAS": "FFF4DC", "NÃO APTO": "FBE7E5"}[v0["status"]]
    t = doc.add_table(rows=1, cols=1)
    c = t.rows[0].cells[0]
    shade(c, color)
    c.text = ""
    r1 = c.paragraphs[0].add_run(f"Parecer: {v0['status']}\n")
    r1.bold = True
    r1.font.size = Pt(14)
    r1.font.name = "Georgia"
    c.paragraphs[0].add_run(v0["text"])
    doc.add_paragraph()

    doc.add_heading("1. Checklist de validação", 1)
    table(["Categoria", "Item", "Situação", "Detalhe", "Recomendação"],
          [[c["categoria"], c["item"], c["status"], c["detalhe"], c["recomendacao"]] for c in R["checks"]],
          widths=[2.0, 3.0, 1.8, 5.6, 4.6])
    doc.add_heading("2. Recomendações para a estimativa", 1)
    for r in recommendations(eda):
        doc.add_paragraph(r, style="List Number")

    doc.add_heading("3. Banco de dados e consistência", 1)
    dh = getattr(eda, "dh", None)
    if dh:
        table(["Litologia", "Domínio", "Amostras"],
              [[k, dh["domain_map"].get(k, k), n] for k, n in sorted(dh["litho_codes"].items(), key=lambda kv: -kv[1])])
        figure(_png(plots.traces(eda)), "Bocas e traços dos furos em planta.", 14)
    table(["Variável", "Ausentes", "% ausente", "Códigos sem dado", "Abaixo do LD"],
          [[r["variable"], r["missing"], _f(r["missing_pct"], 2), s["sentinels"], s["below_ld"]]
           for r, s in zip(R["missing"], R["sentinels"])])
    if R["closure"]:
        figure(_png(plots.closure(eda)), "Soma dos óxidos por domínio.", 14)

    doc.add_heading("4. Suporte amostral e compositagem", 1)
    if R["lengths"]:
        figure(_png(plots.sample_lengths(eda)), "Comprimentos de amostra.", 14)
    if R["composite"]:
        table(["Variável", "Média amostras", "Média compostos", "Diferença (%)"],
              [[c["variable"], _f(c["mean_raw_lw"], 4), _f(c["mean_comp_lw"], 4), _f(c["diff_pct"], 3)]
               for c in R["composite"]["conservation"]])

    doc.add_heading("5. Estatística descritiva (compostos desagrupados)", 1)
    for d in R["domains"]:
        doc.add_heading(d, 2)
        table(STATS_HDR, _stats_rows(eda, "decl", d))
    for v in eda.variables:
        figure(_png(plots.histograms(eda, v)), f"Histogramas desagrupados de {v}.")
    figure(_png(plots.boxplots(eda)), "Box plots por domínio.")

    doc.add_heading("6. Correlações", 1)
    figure(_png(plots.correlation(eda)), "Correlação de Pearson.", 11)
    figure(_png(plots.scatter_primary(eda)), f"{eda.primary} contra as demais variáveis.")

    doc.add_heading("7. Distribuição espacial e desagrupamento", 1)
    figure(_png(plots.location(eda)), "Localização dos dados.")
    if R["decluster"]:
        figure(_png(plots.declustering(eda)), "Média desagrupada x tamanho de célula.")

    doc.add_heading("8. Estacionaridade e contatos", 1)
    for d in R["domains"]:
        if eda.primary in R["swath"].get(d, {}):
            figure(_png(plots.swath(eda, d)), f"Swath de {eda.primary} em {d}.")
    fig = plots.contacts(eda)
    if fig:
        figure(_png(fig), "Perfis de teor nos contatos.")

    doc.add_heading("9. Continuidade espacial", 1)
    for d in R["vario"]:
        figure(_png(plots.variograms(eda, d)), f"Variogramas de {eda.primary} em {d}.")
    doc.save(path)
    return path
