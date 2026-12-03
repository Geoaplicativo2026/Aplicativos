// Relatório HTML autocontido gerado no navegador (figuras rasterizadas pelo Plotly).
import { fmt, OK, ATENCAO, CRITICO } from "./engine.js";
import * as C from "./charts.js";

const plu = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STATUS_CLS = { [OK]: "ok", [ATENCAO]: "warn", [CRITICO]: "crit" };
const VERDICT_CLS = { "APTO": "ok", "APTO COM RESSALVAS": "warn", "NÃO APTO": "crit" };

const CSS = `:root{--navy:#1B3A5C;--ok:#2E7D4F;--ok-bg:#E8F4EC;--warn:#9A6500;--warn-bg:#FFF4DC;--crit:#B3261E;--crit-bg:#FBE7E5;--line:#d7dce2}
*{box-sizing:border-box}body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#1d232b;max-width:1050px;margin:0 auto;padding:28px 34px;line-height:1.45}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif;color:var(--navy);line-height:1.2}h1{font-size:22pt;margin:0 0 4px}
h2{font-size:15pt;border-bottom:2px solid var(--navy);padding-bottom:4px;margin-top:34px}h3{font-size:12pt;margin-top:22px}
.meta{color:#5a6573;font-size:10pt}table{border-collapse:collapse;width:100%;margin:6px 0 16px;font-size:9.5pt}
th{background:var(--navy);color:#fff;text-align:left;padding:5px 7px;font-weight:600}td{padding:4px 7px;border-bottom:1px solid var(--line);vertical-align:top}
tr:nth-child(even) td{background:#f4f6f9}td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.badge{display:inline-block;padding:1px 8px;border-radius:10px;font-size:8.5pt;font-weight:700;white-space:nowrap}
.badge.ok{background:var(--ok-bg);color:var(--ok)}.badge.warn{background:var(--warn-bg);color:var(--warn)}.badge.crit{background:var(--crit-bg);color:var(--crit)}
.verdict{border-radius:8px;padding:16px 20px;margin:18px 0;border-left:8px solid}.verdict.ok{background:var(--ok-bg);border-color:var(--ok)}
.verdict.warn{background:var(--warn-bg);border-color:var(--warn)}.verdict.crit{background:var(--crit-bg);border-color:var(--crit)}
.verdict b{font-family:Georgia,serif;font-size:17pt;display:block;margin-bottom:4px}
.callout{border-left:5px solid var(--navy);background:#eef2f7;padding:8px 12px;margin:10px 0;font-size:10pt}
figure{margin:12px 0 20px;text-align:center;page-break-inside:avoid}figure img{max-width:100%}figcaption{font-size:9pt;color:#5a6573;margin-top:4px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}ol.toc{columns:2;font-size:10pt}ol.rec li{margin-bottom:6px}.small{font-size:9pt;color:#5a6573}
@media print{body{padding:0}}`;

async function img(fig, w = 900, h = 400) {
  const div = document.createElement("div");
  div.style.cssText = `position:fixed;left:-10000px;top:0;width:${w}px;height:${h}px`;
  document.body.appendChild(div);
  try {
    const layout = { ...fig.layout, width: w, height: h };
    const data = fig.data.map((t) => (t.type === "scattergl" ? { ...t, type: "scatter" } : t));
    await window.Plotly.newPlot(div, data, layout, { staticPlot: true });
    return await window.Plotly.toImage(div, { format: "png", width: w, height: h, scale: 1.6 });
  } finally { window.Plotly.purge(div); div.remove(); }
}

export async function buildReport(S, progress = () => {}) {
  const R = S.out.results, comp = S.out.comp, colors = S.colors, P = R.primary;
  const parts = [];
  let nf = 0, nt = 0;
  const add = (s) => parts.push(s);
  const p = (s) => add(`<p>${esc(s)}</p>`);
  const fig = async (f, cap, w, h) => { nf++; const src = await img(f, w, h); add(`<figure><img src="${src}" alt="${esc(cap)}"><figcaption>Figura ${nf}. ${esc(cap)}</figcaption></figure>`); };
  const tbl = (hdr, rows, cap, num = []) => {
    nt++; const nc = new Set(num);
    add((cap ? `<p class="small">Tabela ${nt}. ${esc(cap)}</p>` : "") + `<table><thead><tr>${hdr.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
      rows.map((r) => "<tr>" + r.map((c, j) => (c && c.__html ? `<td>${c.__html}</td>` : `<td class="${nc.has(j) ? "num" : ""}">${esc(c)}</td>`)).join("") + "</tr>").join("") + "</tbody></table>");
  };
  const badge = (s) => ({ __html: `<span class="badge ${STATUS_CLS[s]}">${esc(s)}</span>` });
  const sections = ["Checklist de validação", "Recomendações para a estimativa", "Banco de dados e consistência", "Suporte amostral e compositagem",
    "Estatística descritiva", "Valores extremos", "Correlações", "Distribuição espacial e desagrupamento", "Estacionaridade (swath)",
    "Contatos entre domínios", "Continuidade espacial (variografia)", "Parâmetros da análise"];
  const sec = (i) => add(`<h2 id="s${i}">${i}. ${sections[i - 1]}</h2>`);
  const v0 = R.verdict;
  const now = new Date();
  add(`<h1>Análise exploratória de dados para estimativa de recursos</h1>`);
  add(`<div class="meta">Gerado pelo GeoEDA (app web) em ${now.toLocaleDateString("pt-BR")} ${now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Arquivo ${esc(S.fileName)}: ${R.n_rows} amostras, ${R.n_holes} furos, ${R.domains.length} domínios, variável principal ${esc(P)}.</div>`);
  add(`<div class="verdict ${VERDICT_CLS[v0.status]}"><b>${esc(v0.status)}</b>${esc(v0.text)}<div class="small" style="margin-top:6px">${v0.n_ok} itens OK, ${v0.n_warn} de atenção, ${v0.n_crit} críticos.</div></div>`);
  add('<ol class="toc">' + sections.map((s, i) => `<li><a href="#s${i + 1}">${s}</a></li>`).join("") + "</ol>");

  sec(1);
  tbl(["Categoria", "Item", "Situação", "Detalhe", "Recomendação"], R.checks.map((c) => [c.categoria, c.item, badge(c.status), c.detalhe, c.recomendacao]), "Resultado de cada critério de validação.");
  sec(2);
  add('<ol class="rec">' + R.recommendations.map((r) => `<li>${esc(r)}</li>`).join("") + "</ol>");

  progress("Relatório: banco de dados");
  sec(3);
  const m = R.mapping;
  if (!R.drillhole) tbl(["Função", "Coluna"], [["Furo", m.hole], ["X / Y / Z", `${m.x} / ${m.y} / ${m.z}`], ["De / Até", `${m.from || "-"} / ${m.to || "-"}`], ["Domínio", m.domain || "-"], ["Variáveis", R.variables.join(", ")]], "Mapeamento de colunas.");
  tbl(["Variável", "Ausentes", "% ausente", "Códigos sem dado", "Abaixo do LD", "Outros negativos"],
    R.missing.map((x, i) => [x.variable, x.missing, fmt(x.missing_pct, 2), R.sentinels[i].sentinels, R.sentinels[i].below_ld, R.sentinels[i].other_negative]), "Valores ausentes e códigos especiais.", [1, 2, 3, 4, 5]);
  const dh = R.drillhole;
  if (dh) {
    add("<h3>Tabelas de furos</h3>");
    const q = dh.litho_qc;
    tbl(["Tabela", "Registros", "Observação"], [
      ["Collar", dh.n_collar, `${plu(dh.dup_collar.length, "furo repetido", "furos repetidos")}, ${dh.collar_no_assay.length} sem assay`],
      ["Survey", dh.n_survey, `${plu(dh.no_survey.length, "furo", "furos")} sem survey, ${plu(dh.doglegs.length, "dogleg", "doglegs")} acima do limite`],
      ["Litologia", dh.n_litho ?? 0, q ? `${plu(q.overlaps, "sobreposição", "sobreposições")}, ${plu(q.gaps, "lacuna", "lacunas")}` : "não carregada"],
      ["Assay", R.n_rows + dh.n_orphan_assay_rows, `${plu(dh.n_orphan_assay_rows, "amostra", "amostras")} de furos fora do collar`]],
    "Resumo das tabelas de entrada. Desurvey por mínima curvatura; litologia atribuída pela maior sobreposição.", [1]);
    tbl(["Litologia", "Domínio", "Amostras"], Object.entries(dh.litho_codes).map(([k, n]) => [k, dh.domain_map[k] ?? k, n]),
      "Conversão de litologia em domínio. SEM_LITO e códigos marcados com - ficam fora da análise.", [2]);
    await fig(C.tracesFig(dh), "Bocas e traços dos furos em planta. Em vermelho, furos sem survey.", 900, 560);
  }
  const iv = R.intervals;
  if (iv) {
    p(`Foram encontrados ${iv.invalid} intervalos com FROM >= TO, ${iv.overlaps} sobreposições e ${iv.gaps} lacunas (${fmt(iv.gap_length, 1)} m). Ao todo, ${R.n_removed} linhas saíram da análise (duplicatas, intervalos inválidos e sobrepostos). Valores fora do limite físico foram anulados, sem apagar a amostra.`);
    if (iv.overlap_list.length) tbl(["Furo", "FROM", "TO do intervalo anterior"], iv.overlap_list.slice(0, 30).map((o) => [o.hole, fmt(o.from), fmt(o.prev_to)]), "Sobreposições (até 30).", [1, 2]);
  }
  if (R.closure) await fig(C.closureHist(R.closure, R.closure.row_domain || R.closure.total.map(() => "TODOS"), colors), "Soma dos óxidos por domínio. A faixa verde é o fechamento aceito.", 900, 360);

  sec(4);
  if (R.lengths) {
    p(`Os comprimentos de amostra vão de ${fmt(R.lengths.min)} a ${fmt(R.lengths.max)} m, com moda em ${fmt(R.lengths.mode)} m (${fmt(R.lengths.pct_mode, 0)}% das amostras). A compositagem usa a moda como comprimento nominal.`);
    await fig(C.lengthsHist(R.lengths.lengths, R.lengths.mode), "Histograma dos comprimentos de amostra.", 900, 320);
  }
  if (R.composite) tbl(["Variável", "Média amostras (pond. comprimento)", "Média compostos", "Diferença (%)"],
    R.composite.conservation.map((c) => [c.variable, fmt(c.mean_raw_lw, 4), fmt(c.mean_comp_lw, 4), fmt(c.diff_pct, 3)]), "Conservação de metal na compositagem best-fit.", [1, 2, 3]);

  progress("Relatório: estatística");
  sec(5);
  add('<div class="callout">As tabelas de compostos desagrupados são a referência para validar o modelo. Média simples de dado agrupado em zona rica superestima o teor global.</div>');
  const hdr = ["Variável", "n", "Mín", "Q1", "Mediana", "Média", "Q3", "Máx", "Desv. pad.", "CV", "Assimetria"];
  const srow = (v, s) => [v, s.n, fmt(s.min, 3), fmt(s.q1, 3), fmt(s.median, 3), fmt(s.mean, 3), fmt(s.q3, 3), fmt(s.max, 3), fmt(s.std, 3), fmt(s.cv, 2), fmt(s.skew, 2)];
  for (const d of R.domains) {
    add(`<h3>${esc(d)}</h3>`);
    tbl(hdr, R.variables.filter((v) => R.stats.decl[d][v].n).map((v) => srow(v, R.stats.decl[d][v])), `Compostos desagrupados, domínio ${d}.`, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    tbl(hdr, R.variables.filter((v) => R.stats.comp[d][v].n).map((v) => srow(v, R.stats.comp[d][v])), `Compostos sem peso, domínio ${d}.`, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }
  for (const v of R.variables) {
    progress(`Relatório: gráficos de ${v}`);
    const imgs = [];
    for (const d of R.domains) imgs.push(await img(C.histogram(comp, d, v, R.stats, colors), 520, 330));
    nf++;
    add(`<figure><div class="grid2">${imgs.map((s) => `<img src="${s}">`).join("")}</div><figcaption>Figura ${nf}. Histogramas desagrupados de ${esc(v)} por domínio.</figcaption></figure>`);
    await fig(C.probability(comp, R.domains, v, colors), `Gráfico de probabilidade de ${v} por domínio.`, 900, 380);
  }
  await fig(C.boxplots(comp, R.domains, P, colors), `Box plot de ${P} por domínio.`, 900, 360);

  sec(6);
  for (const [d, dd] of Object.entries(R.outliers)) {
    const rows = Object.entries(dd).filter(([, o]) => o).map(([v, o]) => {
      const s = o.suggestion;
      return [v, fmt(o.deciles[9].metal_pct, 1), fmt(o.top_percentiles[9].metal_pct, 1), fmt(o.deciles[8].mean ? o.deciles[9].mean / o.deciles[8].mean : NaN, 2), o.needs_cap ? "sim" : "não",
        s ? fmt(s.cap, 3) : "-", s ? fmt(s.metal_loss_pct, 1) : "-", s ? `${fmt(s.cv_before)} -> ${fmt(s.cv_after)}` : "-"];
    });
    if (rows.length) tbl(["Variável", "% metal decil 10", "% metal percentil 100", "Decil 10 / decil 9", "Corte?", "Corte sugerido", "Perda de metal (%)", "CV antes -> depois"], rows, `Análise de decis de Parrish, domínio ${d}.`, [1, 2, 3, 5, 6]);
  }

  progress("Relatório: correlações");
  sec(7);
  await fig(C.heatmap(R.corr.pearson, R.variables, "Correlação de Pearson"), "Matriz de correlação de Pearson (compostos, todos os domínios).", 640, 520);
  const other = R.variables.find((v) => v !== P);
  if (other) await fig(C.scatter(comp, R.domains, P, other, colors), `Dispersão ${other} x ${P} por domínio.`, 900, 420);

  progress("Relatório: espacial");
  sec(8);
  const sp = R.spacing;
  if (sp) p(`Espaçamento entre furos (distância ao vizinho mais próximo em planta): mediana de ${fmt(sp.median, 0)} m, P10 de ${fmt(sp.p10, 0)} m e P90 de ${fmt(sp.p90, 0)} m.`);
  await fig(C.planView(comp, P), `Planta com a média de ${P} por furo.`, 900, 520);
  await fig(C.section(comp, P, "X"), `Projeção X-Z de ${P}.`, 900, 380);
  if (Object.keys(R.decluster).length) {
    await fig(C.declusterCurves(R, colors, P), "Diferença entre a média desagrupada e a média simples em função do tamanho da célula. Círculo = célula escolhida.", 900, 400);
    tbl(["Domínio", "Média simples", "Média desagrupada", "Diferença (%)", "Célula (m)"], Object.entries(R.decluster).map(([d, r]) => [d, fmt(r.naive), fmt(r.declustered_mean), fmt(r.diff_pct, 2), fmt(r.best_size, 0)]), `Desagrupamento de ${P}.`, [1, 2, 3, 4]);
  }

  progress("Relatório: swath");
  sec(9);
  for (const d of R.domains) {
    const sw = R.swath[d][P];
    const ims = [];
    for (const a of ["X", "Y", "Z"]) if (sw[a]) ims.push(await img(C.swathFig(sw[a], P, a, d), 600, 340));
    nf++;
    add(`<figure><div class="grid2">${ims.map((s) => `<img src="${s}">`).join("")}</div><figcaption>Figura ${nf}. Swath de ${esc(P)} em ${esc(d)}: média simples e desagrupada por fatia.</figcaption></figure>`);
  }

  progress("Relatório: contatos");
  sec(10);
  const cts = R.contacts[P] || [];
  if (cts.length) {
    const ims = [];
    for (const c of cts) ims.push(await img(C.contactFig(c, P), 560, 330));
    nf++;
    add(`<figure><div class="grid2">${ims.map((s) => `<img src="${s}">`).join("")}</div><figcaption>Figura ${nf}. Teor médio de ${esc(P)} em função da distância ao contato, medida ao longo do furo.</figcaption></figure>`);
    tbl(["Contato", "Compostos", "Salto no contato", "Gradiente nas bordas", "Tipo"], cts.map((c) => [c.pair.join(" x "), c.n, fmt(c.jump), fmt(c.gradient), c.kind]), null, [1, 2, 3]);
  } else p("Sem contatos suficientes entre domínios para análise.");

  progress("Relatório: variografia");
  sec(11);
  const vp = R.vario_params;
  p(`Lag horizontal de ${fmt(vp.lag, 1)} m (${vp.nlags} lags), tolerância angular de ${fmt(vp.ang_tol, 1)}°, largura de banda de ${fmt(vp.bandwidth, 0)} m e mergulho de até ${fmt(vp.dip_tol, 0)}° para pares horizontais. O down-hole usa lag igual ao comprimento do composto (${fmt(vp.dh_lag, 2)} m). O ajuste é preliminar: pepita ancorada no down-hole e uma estrutura esférica, com peso N/h para valorizar os primeiros lags.`);
  const vrows = [];
  for (const [d, fits] of Object.entries(R.vario_fit)) for (const [v, f] of Object.entries(fits)) {
    const fd = f.downhole, fo = f.omni;
    vrows.push([d, v, fmt(f.variance, 4), fd ? fmt(fd.nugget, 4) : "-", fd ? fmt(fd.rel_nugget * 100, 0) : "-", fd ? fmt(fd.range, 1) : "-", fo ? fmt(fo.sill, 4) : "-", fo ? fmt(fo.range, 0) : "-"]);
  }
  tbl(["Domínio", "Variável", "Variância", "Pepita", "Pepita (%)", "Alcance DH (m)", "Contribuição C", "Alcance horiz. (m)"], vrows, "Parâmetros preliminares de variograma.", [2, 3, 4, 5, 6, 7]);
  for (const d of Object.keys(R.vario)) {
    const ex = R.vario[d], f = R.vario_fit[d][P];
    const ims = [await img(C.varioFig(ex, f, P, "DH", `Down-hole: ${P} em ${d}`), 560, 330), await img(C.varioFig(ex, f, P, "OMNI", "Omnidirecional horizontal"), 560, 330),
      await img(C.varioDirs(ex, f, P, vp.azimuths), 560, 330)];
    nf++;
    add(`<figure><div class="grid2">${ims.map((s) => `<img src="${s}">`).join("")}</div><figcaption>Figura ${nf}. Variogramas experimentais de ${esc(P)} em ${esc(d)}. Números = pares por lag; linha pontilhada = variância desagrupada.</figcaption></figure>`);
  }

  sec(12);
  tbl(["Parâmetro", "Valor"], Object.entries(R.config).filter(([k]) => k !== "closure_factors").map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)]), "Configuração usada nesta análise.");
  add('<p class="small">Referências de método: Isaaks &amp; Srivastava (1989); Journel &amp; Huijbregts (1978); Deutsch &amp; Journel (1998), GSLIB; Parrish (1997), Geologist\'s Gordian knot: to cut or not to cut; Rossi &amp; Deutsch (2014), Mineral Resource Estimation; Abzalov (2016), Applied Mining Geology.</p>');

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório GeoEDA</title><style>${CSS}</style></head><body>${parts.join("")}</body></html>`;
}
