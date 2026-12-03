// Construtores de figuras Plotly. Cada função devolve {data, layout} para a tela e para o relatório.
import { sph, quantile } from "./engine.js";

export const NAVY = "#1B3A5C";
export const PALETTE = ["#1B3A5C", "#C8102E", "#2E8B57", "#E39B17", "#6A4C93", "#1F9BB5", "#8C564B", "#7F7F7F"];
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function domColors(domains) {
  const c = {}; domains.forEach((d, i) => { c[d] = PALETTE[i % PALETTE.length]; }); return c;
}

const base = (title, extra = {}) => ({
  title: title ? { text: title, font: { family: "Georgia, serif", size: 14, color: NAVY }, x: 0.01, xanchor: "left" } : undefined,
  margin: { l: 58, r: 18, t: title ? 42 : 16, b: 78 },
  font: { family: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif", size: 11, color: "#1d232b" },
  paper_bgcolor: "#fff", plot_bgcolor: "#fff",
  xaxis: { gridcolor: "#e6e9ee", zeroline: false, linecolor: "#9aa3ad" },
  yaxis: { gridcolor: "#e6e9ee", zeroline: false, linecolor: "#9aa3ad" },
  legend: { orientation: "h", y: -0.32, yanchor: "top", font: { size: 10 } },
  hoverlabel: { font: { size: 11 } },
  ...extra,
});

export function histogram(comp, d, v, stats, colors, logx = null) {
  const rows = comp.filter((c) => c.DOMAIN === d && isNum(c[v]));
  const x = rows.map((c) => c[v]), w = rows.map((c) => c.W);
  if (x.length < 2) return { data: [], layout: base(`${v} em ${d}: sem dados`) };
  const s = stats.decl[d][v];
  const mn = Math.min(...x), mx = Math.max(...x);
  const useLog = logx === null ? (s.skew > 1.5 && mn > 0) : logx && mn > 0;
  const nb = 30;
  const edges = [];
  for (let i = 0; i <= nb; i++) edges.push(useLog ? Math.pow(10, Math.log10(mn) + (Math.log10(mx) - Math.log10(mn)) * i / nb) : mn + (mx - mn) * i / nb);
  const f = new Array(nb).fill(0), fn = new Array(nb).fill(0);
  const W = w.reduce((a, b) => a + b, 0);
  x.forEach((xv, i) => {
    let k = 0; while (k < nb - 1 && xv >= edges[k + 1]) k++;
    f[k] += 100 * w[i] / W; fn[k] += 100 / x.length;
  });
  const centers = edges.slice(0, -1).map((e, i) => (useLog ? Math.sqrt(e * edges[i + 1]) : (e + edges[i + 1]) / 2));
  const widths = edges.slice(0, -1).map((e, i) => (edges[i + 1] - e) * 0.95);
  const mNaive = stats.comp[d][v].mean;
  return {
    data: [
      { type: "bar", x: centers, y: f, width: widths, name: "desagrupado", marker: { color: colors[d] || NAVY, opacity: 0.85 },
        hovertemplate: `${v} %{x:.4g}<br>%{y:.2f}%<extra>desagrupado</extra>` },
      { type: "scatter", mode: "lines", x: centers, y: fn, name: "sem peso", line: { color: "#888", width: 1.3, shape: "hvh" } },
    ],
    layout: base(`Histograma de ${v} em ${d}`, {
      xaxis: { title: v + (useLog ? " (log)" : ""), type: useLog ? "log" : "linear", gridcolor: "#e6e9ee" },
      yaxis: { title: "Frequência (%)", gridcolor: "#e6e9ee" }, bargap: 0,
      shapes: [vline(s.mean, NAVY, "dash"), vline(mNaive, "#888", "dot")],
      annotations: [{ xref: "paper", yref: "paper", x: 0.99, y: 0.98, xanchor: "right", yanchor: "top", align: "right", showarrow: false,
        text: `n = ${s.n}<br>média desag. = ${s.mean.toPrecision(4)}<br>média simples = ${mNaive.toPrecision(4)}<br>CV = ${s.cv.toFixed(2)}`,
        bgcolor: "rgba(255,255,255,.85)", bordercolor: "#ccd", borderwidth: 1, font: { size: 10 } }],
    }),
  };
}

function vline(x, color, dash = "dash") {
  return { type: "line", xref: "x", yref: "paper", x0: x, x1: x, y0: 0, y1: 1, line: { color, width: 1.4, dash } };
}

// inversa da normal padrão (Acklam)
export function normInv(p) {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

const PROB_TICKS = [0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.99, 0.999];

export function probability(comp, domains, v, colors, cap = null, onlyDomain = null) {
  let positive = true;
  const data = [];
  for (const d of domains) {
    if (onlyDomain && d !== onlyDomain) continue;
    const x = comp.filter((c) => c.DOMAIN === d && isNum(c[v])).map((c) => c[v]).sort((a, b) => a - b);
    if (x.length < 5) continue;
    if (x[0] <= 0) positive = false;
    const step = Math.max(1, Math.floor(x.length / 3000));
    const xs = [], ys = [];
    for (let i = 0; i < x.length; i += step) { xs.push(x[i]); ys.push(normInv((i + 0.5) / x.length)); }
    if ((x.length - 1) % step) { xs.push(x[x.length - 1]); ys.push(normInv((x.length - 0.5) / x.length)); }
    data.push({ type: "scattergl", mode: "markers", x: xs, y: ys, name: d, marker: { size: 4, color: colors[d] },
      hovertemplate: `${d}<br>${v} %{x:.4g}<extra></extra>` });
  }
  const shapes = cap ? [vline(cap, "#C8102E", "dash")] : [];
  return { data, layout: base(`Gráfico de probabilidade de ${v}`, {
    xaxis: { title: v + (positive ? " (log)" : ""), type: positive ? "log" : "linear", gridcolor: "#e6e9ee" },
    yaxis: { title: "Probabilidade acumulada (%)", tickvals: PROB_TICKS.map(normInv), ticktext: PROB_TICKS.map((t) => String(+(t * 100).toPrecision(3))), gridcolor: "#e6e9ee" },
    shapes,
  }) };
}

export function boxplots(comp, domains, v, colors) {
  return { data: domains.map((d) => ({ type: "box", name: d, y: comp.filter((c) => c.DOMAIN === d && isNum(c[v])).map((c) => c[v]),
    marker: { color: colors[d], size: 3 }, boxpoints: "outliers", line: { width: 1.2 } })),
  layout: base(`Box plot de ${v} por domínio`, { showlegend: false, yaxis: { title: v, gridcolor: "#e6e9ee" } }) };
}

export function barMissing(R) {
  return { data: [{ type: "bar", x: R.missing.map((m) => m.variable), y: R.missing.map((m) => m.missing_pct), marker: { color: NAVY },
    text: R.missing.map((m) => m.missing_pct.toFixed(1) + "%"), textposition: "outside" }],
  layout: base("Valores ausentes por variável", { yaxis: { title: "% ausente", gridcolor: "#e6e9ee", rangemode: "tozero" } }) };
}

export function lengthsHist(lengths, mode) {
  const L = lengths.filter(isNum);
  return { data: [{ type: "histogram", x: L.map((l) => Math.min(l, 10)), xbins: { start: 0, end: Math.min(10, Math.max(...L)) + 0.25, size: 0.25 }, marker: { color: NAVY, line: { color: "#fff", width: 0.5 } } }],
    layout: base("Comprimento das amostras", { xaxis: { title: "Comprimento (m)", gridcolor: "#e6e9ee" }, yaxis: { title: "Amostras", gridcolor: "#e6e9ee" }, shapes: [vline(mode, "#C8102E")] }) };
}

export function closureHist(closure, rowsDomain, colors) {
  const groups = {};
  closure.total.forEach((t, i) => { if (!isNum(t)) return; const d = rowsDomain[i]; (groups[d] = groups[d] || []).push(Math.max(90, Math.min(110, t))); });
  const [lo, hi] = closure.range;
  return { data: Object.keys(groups).sort().map((d) => ({ type: "histogram", name: d, x: groups[d], xbins: { start: 90, end: 110.5, size: 0.5 }, marker: { color: colors[d] || "#888" } })),
    layout: base("Fechamento químico (soma dos óxidos)", { barmode: "stack", xaxis: { title: "Soma (%)", gridcolor: "#e6e9ee" }, yaxis: { title: "Amostras", gridcolor: "#e6e9ee" },
      shapes: [{ type: "rect", xref: "x", yref: "paper", x0: lo, x1: hi, y0: 0, y1: 1, fillcolor: "#2E8B57", opacity: 0.08, line: { width: 0 } }] }) };
}

export function heatmap(m, variables, title) {
  const z = m.map((r) => r.map((v) => (isNum(v) ? v : null)));
  return { data: [{ type: "heatmap", z, x: variables, y: variables, zmin: -1, zmax: 1, colorscale: "RdBu", reversescale: true,
    text: z.map((r) => r.map((v) => (v === null ? "" : v.toFixed(2)))), texttemplate: "%{text}", hovertemplate: "%{y} x %{x}: %{z:.3f}<extra></extra>" }],
  layout: base(title, { yaxis: { autorange: "reversed" }, margin: { l: 70, r: 20, t: 42, b: 70 } }) };
}

export function scatter(comp, domains, vx, vy, colors) {
  return { data: domains.map((d) => {
    const r = comp.filter((c) => c.DOMAIN === d && isNum(c[vx]) && isNum(c[vy]));
    return { type: "scattergl", mode: "markers", name: d, x: r.map((c) => c[vx]), y: r.map((c) => c[vy]), marker: { size: 3.5, color: colors[d], opacity: 0.6 } };
  }), layout: base(`${vy} x ${vx}`, { xaxis: { title: vx, gridcolor: "#e6e9ee" }, yaxis: { title: vy, gridcolor: "#e6e9ee" } }) };
}

export function planView(comp, v) {
  const by = new Map();
  for (const c of comp) {
    if (!by.has(c.HOLEID)) by.set(c.HOLEID, { x: 0, y: 0, s: 0, n: 0, k: 0 });
    const o = by.get(c.HOLEID); o.x += c.X; o.y += c.Y; o.k++;
    if (isNum(c[v])) { o.s += c[v] * c.LENGTH; o.n += c.LENGTH; }
  }
  const H = [...by.entries()];
  return { data: [{ type: "scattergl", mode: "markers", x: H.map(([, o]) => o.x / o.k), y: H.map(([, o]) => o.y / o.k),
    text: H.map(([h, o]) => `${h}: ${(o.s / o.n).toFixed(3)}`), hovertemplate: "%{text}<extra></extra>",
    marker: { size: 8, color: H.map(([, o]) => (o.n ? o.s / o.n : null)), colorscale: "Viridis", showscale: true, colorbar: { title: v, thickness: 12 } } }],
  layout: base(`Planta: média de ${v} por furo`, { xaxis: { title: "X", gridcolor: "#e6e9ee", tickformat: "d" }, yaxis: { title: "Y", scaleanchor: "x", gridcolor: "#e6e9ee", tickformat: "d" } }) };
}

export function section(comp, v, axis = "X") {
  return { data: [{ type: "scattergl", mode: "markers", x: comp.map((c) => c[axis]), y: comp.map((c) => c.Z),
    marker: { size: 3, color: comp.map((c) => (isNum(c[v]) ? c[v] : null)), colorscale: "Viridis", showscale: true, colorbar: { title: v, thickness: 12 } },
    hovertemplate: `${axis} %{x:.0f}<br>Z %{y:.1f}<extra></extra>` }],
  layout: base(`Projeção ${axis}-Z de ${v}`, { xaxis: { title: axis, gridcolor: "#e6e9ee", tickformat: "d" }, yaxis: { title: "Z", gridcolor: "#e6e9ee" } }) };
}

export function view3d(comp, v, colorBy = "valor", colors = {}) {
  const step = Math.max(1, Math.floor(comp.length / 20000));
  const r = comp.filter((_, i) => i % step === 0);
  const byDomain = colorBy === "dominio";
  return { data: [{ type: "scatter3d", mode: "markers", x: r.map((c) => c.X), y: r.map((c) => c.Y), z: r.map((c) => c.Z),
    text: r.map((c) => `${c.HOLEID} ${c.DOMAIN}<br>${v} ${isNum(c[v]) ? c[v].toFixed(3) : "-"}`), hovertemplate: "%{text}<extra></extra>",
    marker: byDomain ? { size: 2, color: r.map((c) => colors[c.DOMAIN] || "#888") }
      : { size: 2, color: r.map((c) => (isNum(c[v]) ? c[v] : null)), colorscale: "Viridis", showscale: true, colorbar: { title: v, thickness: 12 } } }],
  layout: { ...base(`Compostos em 3D (${byDomain ? "domínio" : v})`), margin: { l: 0, r: 0, t: 40, b: 0 },
    scene: { aspectmode: "data", xaxis: { title: "X", tickformat: "d" }, yaxis: { title: "Y", tickformat: "d" }, zaxis: { title: "Z" } } } };
}

export function declusterCurves(R, colors, primary) {
  const data = [];
  for (const [d, r] of Object.entries(R.decluster)) {
    data.push({ type: "scatter", mode: "lines+markers", name: d, x: r.sizes, y: r.means.map((mm) => 100 * (mm - r.naive) / r.naive),
      line: { color: colors[d] }, marker: { size: 5 }, hovertemplate: `${d}<br>célula %{x:.0f} m<br>média ${primary}: %{customdata:.3f}<extra></extra>`, customdata: r.means });
    data.push({ type: "scatter", mode: "markers", x: [r.best_size], y: [100 * (r.declustered_mean - r.naive) / r.naive], showlegend: false,
      marker: { size: 13, symbol: "circle-open", color: colors[d], line: { width: 2.5 } }, hoverinfo: "skip" });
  }
  return { data, layout: base(`Média desagrupada de ${primary} x tamanho da célula`, {
    xaxis: { title: "Tamanho da célula (m)", gridcolor: "#e6e9ee" }, yaxis: { title: "Diferença para a média simples (%)", gridcolor: "#e6e9ee", zeroline: true, zerolinecolor: "#999" } }) };
}

export function swathFig(sw, v, axis, d) {
  if (!sw) return { data: [], layout: base(`Swath ${axis}: sem dados`) };
  return { data: [
    { type: "bar", x: sw.centers, y: sw.count, yaxis: "y2", name: "compostos", marker: { color: "#dde3ea" }, hovertemplate: "%{y} compostos<extra></extra>" },
    { type: "scatter", mode: "lines+markers", x: sw.centers, y: sw.naive, name: "média simples", line: { color: "#999" }, marker: { size: 5 } },
    { type: "scatter", mode: "lines+markers", x: sw.centers, y: sw.declustered, name: "média desagrupada", line: { color: NAVY, width: 2.2 }, marker: { size: 6 } },
  ], layout: base(`Swath de ${v} em ${d} ao longo de ${axis}`, {
    xaxis: { title: axis, gridcolor: "#e6e9ee", tickformat: axis === "Z" ? "" : "d" },
    yaxis: { title: v, gridcolor: "#e6e9ee", overlaying: "y2" },
    yaxis2: { side: "right", showgrid: false, title: "compostos", rangemode: "tozero" },
  }) };
}

export function contactFig(c, v) {
  return { data: [{ type: "scatter", mode: "lines+markers", x: c.centers, y: c.means, line: { color: NAVY, width: 2 }, marker: { size: 6 },
    customdata: c.counts, hovertemplate: "dist %{x} m<br>média %{y:.3f}<br>%{customdata} compostos<extra></extra>" }],
  layout: base(`${c.pair[0]} | ${c.pair[1]} (${c.kind})`, { showlegend: false,
    xaxis: { title: "Distância ao contato ao longo do furo (m)", gridcolor: "#e6e9ee", zeroline: true, zerolinecolor: "#C8102E", zerolinewidth: 2 },
    yaxis: { title: v, gridcolor: "#e6e9ee" },
    annotations: [{ xref: "paper", yref: "paper", x: 0.02, y: 1.0, yanchor: "bottom", showarrow: false, text: c.pair[0], font: { size: 10, color: "#666" } },
      { xref: "paper", yref: "paper", x: 0.98, y: 1.0, xanchor: "right", yanchor: "bottom", showarrow: false, text: c.pair[1], font: { size: 10, color: "#666" } }] }) };
}

function modelTrace(f, hmax, name = "modelo") {
  const hh = []; for (let i = 0; i <= 120; i++) hh.push(hmax * i / 120);
  return { type: "scatter", mode: "lines", x: hh, y: hh.map((h) => (h === 0 ? 0 : f.nugget + f.sill * sph(h, f.range))), name,
    line: { color: "#C8102E", width: 2 }, hoverinfo: "skip" };
}

export function varioFig(ex, fit, v, series, title) {
  const e = ex[series][v];
  const f = series === "DH" ? fit.downhole : series === "OMNI" ? fit.omni : fit.directional[series];
  const hmax = Math.max(...e.h, 1) * 1.05;
  const data = [{ type: "scatter", mode: "markers+text", x: e.h, y: e.gamma, name: "experimental", text: e.npairs.map(String), textposition: "top center",
    textfont: { size: 8, color: "#999" }, marker: { size: 8, color: NAVY }, hovertemplate: "h %{x:.1f} m<br>γ %{y:.4g}<br>%{text} pares<extra></extra>" }];
  if (f) data.push(modelTrace(f, hmax));
  const shapes = isNum(fit.variance) ? [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: fit.variance, y1: fit.variance, line: { color: "#888", dash: "dot", width: 1 } }] : [];
  const sub = f ? `C0 = ${f.nugget.toPrecision(3)} · C = ${f.sill.toPrecision(3)} · a = ${f.range.toFixed(series === "DH" ? 1 : 0)} m` : "";
  return { data, layout: base(title, { showlegend: false, shapes,
    xaxis: { title: "h (m)", gridcolor: "#e6e9ee", rangemode: "tozero" }, yaxis: { title: "γ(h)", gridcolor: "#e6e9ee", rangemode: "tozero" },
    annotations: sub ? [{ xref: "paper", yref: "paper", x: 0.99, y: 0.02, xanchor: "right", yanchor: "bottom", showarrow: false, text: sub,
      bgcolor: "rgba(255,255,255,.85)", font: { size: 10 } }] : [] }) };
}

export function varioDirs(ex, fit, v, azimuths) {
  const data = azimuths.map((az, i) => {
    const e = ex["AZ" + az][v];
    return { type: "scatter", mode: "lines+markers", x: e.h, y: e.gamma, name: `Az ${az}°`, line: { color: PALETTE[(i + 1) % PALETTE.length], width: 1.4 }, marker: { size: 6 },
      customdata: e.npairs, hovertemplate: `Az ${az}°<br>h %{x:.0f} m<br>γ %{y:.4g}<br>%{customdata} pares<extra></extra>` };
  });
  const shapes = isNum(fit.variance) ? [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: fit.variance, y1: fit.variance, line: { color: "#888", dash: "dot", width: 1 } }] : [];
  return { data, layout: base("Direcionais horizontais", { shapes, xaxis: { title: "h (m)", gridcolor: "#e6e9ee", rangemode: "tozero" }, yaxis: { title: "γ(h)", gridcolor: "#e6e9ee", rangemode: "tozero" } }) };
}

export function decileBars(o, v, d) {
  return { data: [{ type: "bar", x: o.deciles.map((x) => "D" + x.decile), y: o.deciles.map((x) => x.metal_pct), marker: { color: o.deciles.map((_, i) => (i === 9 ? "#C8102E" : NAVY)) },
    text: o.deciles.map((x) => x.metal_pct.toFixed(1) + "%"), textposition: "outside" }],
  layout: base(`Metal por decil: ${v} em ${d}`, { yaxis: { title: "% do metal", gridcolor: "#e6e9ee", rangemode: "tozero" }, showlegend: false }) };
}

export function tracesFig(dh) {
  const noS = new Set(dh.no_survey);
  const mk = (sel) => {
    const x = [], y = [], cx = [], cy = [], txt = [];
    for (const [h, [a, b]] of Object.entries(dh.traces)) {
      if (sel !== noS.has(h) || ![...a, ...b].every(isNum)) continue;
      x.push(a[0], b[0], null); y.push(a[1], b[1], null); cx.push(a[0]); cy.push(a[1]); txt.push(h);
    }
    return { x, y, cx, cy, txt };
  };
  const ok = mk(false), ns = mk(true);
  return { data: [
    { type: "scatter", mode: "lines", x: ok.x, y: ok.y, line: { color: NAVY, width: 1.3 }, hoverinfo: "skip", showlegend: false },
    { type: "scatter", mode: "markers", x: ok.cx, y: ok.cy, text: ok.txt, name: "com survey", marker: { size: 5, color: NAVY }, hovertemplate: "%{text}<extra></extra>" },
    { type: "scatter", mode: "lines", x: ns.x, y: ns.y, line: { color: "#C8102E", width: 1.3 }, hoverinfo: "skip", showlegend: false },
    { type: "scatter", mode: "markers", x: ns.cx, y: ns.cy, text: ns.txt, name: "sem survey", marker: { size: 7, color: "#C8102E" }, hovertemplate: "%{text}<extra></extra>" },
  ], layout: base("Bocas e traços dos furos em planta", { xaxis: { title: "X", gridcolor: "#e6e9ee", tickformat: "d" }, yaxis: { title: "Y", scaleanchor: "x", gridcolor: "#e6e9ee", tickformat: "d" } }) };
}

export { quantile };
