// GeoEDA - motor de cálculo (porte fiel do pacote Python geoeda/python/geoeda).
// Módulo ES puro, sem dependências: roda no navegador, em Web Worker e no Node (testes).

export const ALIASES = {
  hole: ["HOLEID", "HOLE_ID", "BHID", "FURO", "ID_FURO", "IDFURO", "DHID", "HOLE", "SONDAGEM", "ID"],
  x: ["X", "MIDX", "MID_X", "XM", "EAST", "EASTING", "LESTE", "ESTE", "COORD_X", "XCOLLAR"],
  y: ["Y", "MIDY", "MID_Y", "YM", "NORTH", "NORTHING", "NORTE", "COORD_Y", "YCOLLAR"],
  z: ["Z", "MIDZ", "MID_Z", "ZM", "ELEV", "ELEVATION", "COTA", "RL", "COORD_Z", "ZCOLLAR"],
  from: ["FROM", "DE", "INICIO", "DE_M", "FROM_M", "PROF_INI", "DEPTH_FROM"],
  to: ["TO", "ATE", "A", "FIM", "ATE_M", "TO_M", "PROF_FIM", "DEPTH_TO"],
  domain: ["DOMINIO", "DOMAIN", "DOM", "ZONA", "ZONE", "ESTDOM", "COD_DOM"],
  litho: ["LITO", "LITOLOGIA", "LITH", "LITHO", "ROCK", "ROCHA", "LITOTIPO"],
};

export const KNOWN_VARIABLES = ["FE", "SIO2", "AL2O3", "P", "MN", "PPC", "LOI", "TIO2", "CAO", "MGO",
  "FEO", "DENS", "DENSIDADE", "DS", "RECUP", "GRAN"];

export const PHYSICAL_LIMITS = {
  FE: [0, 72.4], SIO2: [0, 100], AL2O3: [0, 60], P: [0, 20], MN: [0, 70], PPC: [0, 40], LOI: [0, 40],
  TIO2: [0, 60], CAO: [0, 60], MGO: [0, 50], DENS: [1, 5.5], DENSIDADE: [1, 5.5], DS: [1, 5.5],
};

export const DEFAULTS = {
  sentinels: [-99, -999, -9999, -99.99, -999.99, -1e20, -1e30, 9999, 99999],
  ld_negative_max: 1.0,
  closure_range: [98.0, 102.0],
  closure_factors: { FE: 1.4297, SIO2: 1, AL2O3: 1, P: 2.2914, MN: 1.2912, PPC: 1, LOI: 1, TIO2: 1, CAO: 1, MGO: 1 },
  gap_tol: 0.01,
  composite_length: null,
  composite_min_coverage: 0.5,
  decluster_ncell: 25,
  decluster_offsets: 5,
  decluster_zratio: null,
  cap_percentiles: [95.0, 97.5, 99.0, 99.5, 99.9],
  parrish_top_decile: 40.0,
  parrish_top_percentile: 10.0,
  parrish_ratio: 2.3,
  vario_nlags: 12,
  vario_lag: null,
  vario_lag_tol: 0.5,
  vario_ang_tol: 22.5,
  vario_bandwidth: null,
  vario_dip_tol: 10.0,
  vario_max_pairs_samples: 6000,
  vario_azimuths: [0.0, 45.0, 90.0, 135.0],
  swath_n: 15,
  contact_max_dist: 20.0,
  contact_bin: 2.0,
  min_samples_domain: 30,
  warn_samples_domain: 100,
  missing_warn: 5.0,
  missing_crit: 20.0,
  closure_warn: 5.0,
  closure_crit: 15.0,
  gap_warn: 5.0,
  cv_warn: 1.0,
  cv_crit: 2.0,
  cluster_warn: 2.0,
  nugget_warn: 0.5,
  metal_conservation_tol: 0.5,
  length_grade_corr_warn: 0.3,
  trend_r2_warn: 0.5,
  trend_change_warn: 15.0,
  seed: 12345,
};

export const OK = "OK", ATENCAO = "ATENÇÃO", CRITICO = "CRÍTICO";

// ----------------------------------------------------------------- utilitários
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const sum = (a) => { let s = 0; for (const v of a) s += v; return s; };
const range = (n) => Array.from({ length: n }, (_, i) => i);

export function pyRound(x) { // round() do Python (meio para o par)
  const r = Math.round(x);
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return r;
}

export function linspace(a, b, n) {
  if (n === 1) return [a];
  const step = (b - a) / (n - 1);
  const out = range(n).map((i) => a + i * step);
  out[n - 1] = b;
  return out;
}

export function normName(s) {
  return String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toUpperCase()
    .replace(/[ -]/g, "_").replace(/[^A-Z0-9_]/g, "");
}

export function toNum(v) {
  if (typeof v === "number") return v;
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim();
  if (s === "" || s.toLowerCase() === "nan" || s.toLowerCase() === "na") return NaN;
  if (/^-?\d+(\.\d{3})*,\d+$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function fmt(v, nd = 2) {
  if (v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v))) return "-";
  const neg = v < 0;
  let [i, d] = Math.abs(v).toFixed(nd).split(".");
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const s = d ? `${i},${d}` : i;
  return neg && Number(Math.abs(v).toFixed(nd)) !== 0 ? "-" + s : s;
}

const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const domStr = (v) => (v === null || v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v)) ? "nan" : String(v));

function cmpHole(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a), sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function quantileSorted(xs, q) { // numpy linear
  const n = xs.length;
  if (!n) return NaN;
  const pos = q * (n - 1);
  const lo = Math.floor(pos), hi = Math.min(n - 1, lo + 1);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}

function interp(x, xp, fp) { // np.interp
  const n = xp.length;
  if (x <= xp[0]) return fp[0];
  if (x >= xp[n - 1]) return fp[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xp[m] <= x) lo = m; else hi = m; }
  if (xp[hi] === xp[lo]) return fp[hi];
  return fp[lo] + (fp[hi] - fp[lo]) * (x - xp[lo]) / (xp[hi] - xp[lo]);
}

export function quantile(x, q, w = null) {
  if (!w) return quantileSorted([...x].sort((a, b) => a - b), q);
  const idx = range(x.length).sort((a, b) => (x[a] - x[b]) || (a - b));
  const xs = idx.map((i) => x[i]), ws = idx.map((i) => w[i]);
  const cw = []; let c = 0;
  for (const v of ws) { c += v; cw.push(c); }
  const p = cw.map((v, i) => (v - ws[i] / 2) / c);
  return interp(q, p, xs);
}

export function describe(xIn, wIn = null) {
  const x = [], w = [];
  for (let i = 0; i < xIn.length; i++) {
    const v = xIn[i];
    if (!isNum(v)) continue;
    if (wIn) { const ww = wIn[i]; if (!isNum(ww) || ww <= 0) continue; w.push(ww); }
    x.push(v);
  }
  const n = x.length;
  if (!n) return { n: 0 };
  const wn = wIn ? w : x.map(() => 1);
  const W = sum(wn);
  let mean = 0; for (let i = 0; i < n; i++) mean += wn[i] * x[i]; mean /= W;
  let m2 = 0, m3 = 0, m4 = 0;
  for (let i = 0; i < n; i++) { const d = x[i] - mean; const d2 = d * d; m2 += wn[i] * d2; m3 += wn[i] * d2 * d; m4 += wn[i] * d2 * d2; }
  m2 /= W; m3 /= W; m4 /= W;
  const std = Math.sqrt(m2);
  const ww = wIn ? w : null;
  let mn = Infinity, mx = -Infinity; for (const v of x) { if (v < mn) mn = v; if (v > mx) mx = v; }
  let sorted = null, sw = null;
  if (!ww) sorted = [...x].sort((a, b) => a - b);
  else {
    const idx = range(n).sort((a, b) => (x[a] - x[b]) || (a - b));
    const xs = idx.map((i) => x[i]), wsr = idx.map((i) => ww[i]);
    const cw = []; let c = 0; for (const v of wsr) { c += v; cw.push(c); }
    sw = { xs, p: cw.map((v, i) => (v - wsr[i] / 2) / c) };
  }
  const Q = (q) => (ww ? interp(q, sw.p, sw.xs) : quantileSorted(sorted, q));
  return {
    n, mean, std, var: m2, cv: mean !== 0 ? std / mean : NaN, min: mn,
    p10: Q(0.10), q1: Q(0.25), median: Q(0.5), q3: Q(0.75), p90: Q(0.90), p95: Q(0.95), p99: Q(0.99), max: mx,
    skew: m2 > 0 ? m3 / Math.pow(m2, 1.5) : 0, kurt: m2 > 0 ? m4 / (m2 * m2) - 3 : 0,
  };
}

function pearson(a, b) {
  const n = a.length;
  if (n < 3) return NaN;
  let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  if (saa <= 0 || sbb <= 0) return NaN;
  return sab / Math.sqrt(saa * sbb);
}

function rankAvg(col) {
  const idx = []; col.forEach((v, i) => { if (isNum(v)) idx.push(i); });
  idx.sort((a, b) => col[a] - col[b]);
  const r = col.map(() => NaN);
  let i = 0;
  while (i < idx.length) {
    let j = i; while (j + 1 < idx.length && col[idx[j + 1]] === col[idx[i]]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]] = avg;
    i = j + 1;
  }
  return r;
}

export function correlation(rows, variables, method = "pearson") {
  let cols = variables.map((v) => rows.map((r) => r[v]));
  if (method === "spearman") cols = cols.map(rankAvg);
  return variables.map((_, i) => variables.map((_, j) => {
    const a = [], b = [];
    for (let k = 0; k < rows.length; k++) if (isNum(cols[i][k]) && isNum(cols[j][k])) { a.push(cols[i][k]); b.push(cols[j][k]); }
    return a.length > 2 ? pearson(a, b) : NaN;
  }));
}

// ------------------------------------------------------------ colunas e leitura
export function detectColumns(headers, rows) {
  const normed = {}; headers.forEach((h) => { normed[normName(h)] = h; });
  const mapping = {}; const used = new Set();
  for (const [role, names] of Object.entries(ALIASES)) {
    for (const n of names) if (normed[n] !== undefined && !used.has(normed[n])) { mapping[role] = normed[n]; used.add(normed[n]); break; }
  }
  const sample = rows.slice(0, 2000);
  const numericLike = (h) => {
    let filled = 0, good = 0;
    for (const r of sample) {
      const v = r[h]; if (v === null || v === undefined || v === "") continue;
      filled++;
      const s = typeof v === "number" ? v : toNum(String(v).trim().replace(/^</, ""));
      if (isNum(s)) good++;
    }
    return filled > 0 && good / filled > 0.9;
  };
  const numeric = headers.filter((h) => !used.has(h) && numericLike(h));
  const known = numeric.filter((h) => KNOWN_VARIABLES.includes(normName(h)));
  mapping.variables = known.length ? known : numeric;
  return mapping;
}

export function applySentinels(rows, variables, sentinels, ldMax) {
  const log = [];
  const sent = new Set(sentinels);
  for (const v of variables) {
    let ns = 0, nld = 0, nneg = 0, ntext = 0;
    for (const r of rows) {
      const raw = r[v];
      let val;
      if (typeof raw === "string" && raw.trim().startsWith("<")) {
        const t = toNum(raw.trim().slice(1).replace(",", "."));
        if (isNum(t)) { r[v] = t / 2; nld++; continue; }
        r[v] = NaN; continue;
      }
      val = toNum(raw);
      const blank = raw === null || raw === undefined || (typeof raw === "string" && ["", "nan", "na"].includes(raw.trim().toLowerCase()));
      if (!isNum(val)) { if (!blank && !(typeof raw === "number")) ntext++; r[v] = NaN; continue; }
      if (sent.has(val) || val <= -1e19) { ns++; r[v] = NaN; continue; }
      if (val < 0 && val >= -ldMax) { nld++; r[v] = Math.abs(val) / 2; continue; }
      if (val < 0) { nneg++; r[v] = NaN; continue; }
      r[v] = val;
    }
    log.push({ variable: v, sentinels: ns, below_ld: nld, other_negative: nneg, non_numeric: ntext });
  }
  return log;
}

// ----------------------------------------------------------------------- QA/QC
function missingTable(rows, variables) {
  const n = rows.length;
  return variables.map((v) => {
    const miss = rows.reduce((a, r) => a + (isNum(r[v]) ? 0 : 1), 0);
    return { variable: v, n, missing: miss, missing_pct: n ? 100 * miss / n : 0 };
  });
}

function duplicates(rows, cols, hole, from) {
  const seen = new Map(), seenHF = new Set();
  const exactIdx = [], sameIdx = [];
  rows.forEach((r, i) => {
    const key = JSON.stringify(cols.map((c) => (typeof r[c] === "number" && Number.isNaN(r[c]) ? null : r[c])));
    if (seen.has(key)) { exactIdx.push(i); return; }
    seen.set(key, i);
  });
  const exact = new Set(exactIdx);
  if (hole && from) {
    rows.forEach((r, i) => {
      const k = JSON.stringify([r[hole], r[from]]);
      if (seenHF.has(k)) { if (!exact.has(i)) sameIdx.push(i); } else seenHF.add(k);
    });
  }
  return { exact: exactIdx.length, exact_idx: exactIdx, same_from: sameIdx.length, same_from_idx: sameIdx };
}

function intervals(rows, idxList, hole, from, to, tol) {
  if (!(hole && from && to)) return null;
  const invalid = [], valid = [];
  for (const i of idxList) {
    const r = rows[i];
    if (!(r[to] - r[from] > 0)) invalid.push(i); else valid.push(i);
  }
  valid.sort((a, b) => cmpHole(rows[a][hole], rows[b][hole]) || (rows[a][from] - rows[b][from]) || (rows[a][to] - rows[b][to]) || (a - b));
  const overlaps = [], gaps = [];
  let total = 0, gapLen = 0;
  const holes = new Set();
  let k0 = 0;
  while (k0 < valid.length) {
    const h = rows[valid[k0]][hole];
    let k1 = k0; while (k1 < valid.length && rows[valid[k1]][hole] === h) k1++;
    holes.add(h);
    let fmin = Infinity, tmax = -Infinity;
    for (let k = k0; k < k1; k++) { fmin = Math.min(fmin, rows[valid[k]][from]); tmax = Math.max(tmax, rows[valid[k]][to]); }
    total += tmax - fmin;
    let prevTo = rows[valid[k0]][to];
    for (let k = k0 + 1; k < k1; k++) {
      const r = rows[valid[k]];
      if (r[from] < prevTo - tol) overlaps.push({ hole: h, from: r[from], prev_to: prevTo, idx: valid[k] });
      else if (r[from] > prevTo + tol) { gaps.push({ hole: h, from: prevTo, to: r[from], length: r[from] - prevTo }); gapLen += r[from] - prevTo; }
      prevTo = Math.max(prevTo, r[to]);
    }
    k0 = k1;
  }
  return { invalid: invalid.length, invalid_idx: invalid, overlaps: overlaps.length, overlap_list: overlaps, gaps: gaps.length,
    gap_list: gaps, gap_length: gapLen, gap_pct: total > 0 ? 100 * gapLen / total : 0, holes: holes.size, drilled_length: total };
}

function rangesCheck(rows, variables, limits) {
  const out = [];
  for (const v of variables) {
    const lim = (limits && limits[v]) || PHYSICAL_LIMITS[v.toUpperCase()];
    if (!lim) continue;
    const vals = [];
    let n = 0;
    for (const r of rows) { const x = r[v]; if (isNum(x) && (x < lim[0] || x > lim[1])) { n++; if (vals.length < 20) vals.push(Math.round(x * 1e4) / 1e4); } }
    out.push({ variable: v, min_allowed: lim[0], max_allowed: lim[1], n_out: n, values: vals });
  }
  return out;
}

function closure(rows, variables, factors, rng, domain) {
  const present = variables.filter((v) => factors[v.toUpperCase()] !== undefined);
  const up = present.map((v) => v.toUpperCase());
  if (!(up.includes("FE") && up.includes("SIO2") && present.length >= 3)) return null;
  const total = rows.map((r) => {
    let t = 0;
    for (const v of present) { if (!isNum(r[v])) return NaN; t += r[v] * factors[v.toUpperCase()]; }
    return t;
  });
  const [lo, hi] = rng;
  let nval = 0, nout = 0, s = 0;
  const byDom = {};
  total.forEach((t, i) => {
    if (!isNum(t)) return;
    nval++; s += t;
    const out = t < lo || t > hi; if (out) nout++;
    if (domain) {
      const d = domStr(rows[i][domain]);
      byDom[d] = byDom[d] || { n: 0, out: 0, s: 0 };
      byDom[d].n++; byDom[d].s += t; if (out) byDom[d].out++;
    }
  });
  const by_domain = {};
  for (const [d, b] of Object.entries(byDom)) by_domain[d] = { n: b.n, pct_out: 100 * b.out / b.n, mean: b.s / b.n };
  return { by_domain, variables: present, n_valid: nval, n_out: nout, pct_out: nval ? 100 * nout / nval : 0,
    mean_total: nval ? s / nval : NaN, total, range: rng };
}

function duplicateCoordinates(rows, x, y, z, variables) {
  if (!(x && y && z)) return { n: 0 };
  const groups = new Map();
  rows.forEach((r, i) => {
    const k = [r[x], r[y], r[z]].map((v) => Math.round(v * 1000) / 1000).join("|");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  let n = 0, conflicting = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    n += g.length;
    if (variables.some((v) => new Set(g.map((i) => rows[i][v]).filter(isNum)).size > 1)) conflicting += g.length;
  }
  return n ? { n, conflicting } : { n: 0 };
}

function sampleLengths(rows, from, to) {
  if (!(from && to)) return null;
  const L = rows.map((r) => { const l = r[to] - r[from]; return l > 0 ? l : NaN; });
  const Lv = L.filter(isNum);
  if (!Lv.length) return null;
  const counts = new Map();
  for (const l of Lv) { const k = Math.round(l * 100) / 100; counts.set(k, (counts.get(k) || 0) + 1); }
  let mode = NaN, best = -1;
  for (const [k, c] of [...counts.entries()].sort((a, b) => a[0] - b[0])) if (c > best) { best = c; mode = k; }
  const s = [...Lv].sort((a, b) => a - b);
  return {
    lengths: L, n: Lv.length, min: s[0], max: s[s.length - 1], mean: sum(Lv) / Lv.length, median: quantileSorted(s, 0.5),
    mode, pct_mode: 100 * best / Lv.length,
    table: [...counts.entries()].sort((a, b) => a[0] - b[0]).slice(0, 40).map(([length, n]) => ({ length, n })),
  };
}

// --------------------------------------------------------------- compositagem
export function bestFit(rows, m, variables, length, minCov, tol) {
  const d = rows.filter((r) => r[m.to] - r[m.from] > 0).map((r, i) => ({ r, i }));
  d.sort((a, b) => cmpHole(a.r[m.hole], b.r[m.hole]) || (a.r[m.from] - b.r[m.from]) || (a.i - b.i));
  const out = [];
  let g0 = 0;
  while (g0 < d.length) {
    const h = d[g0].r[m.hole];
    let g1 = g0; while (g1 < d.length && d[g1].r[m.hole] === h) g1++;
    const g = d.slice(g0, g1).map((o) => o.r);
    const f = g.map((r) => r[m.from]), t = g.map((r) => r[m.to]);
    const mid = f.map((v, i) => (v + t[i]) / 2);
    const dom = g.map((r) => String(r[m.domain]));
    const runs = []; let i0 = 0;
    for (let k = 1; k < g.length; k++) if (Math.abs(f[k] - t[k - 1]) > tol || dom[k] !== dom[k - 1]) { runs.push([i0, k]); i0 = k; }
    runs.push([i0, g.length]);
    for (const [a0, a1] of runs) {
      const a = f[a0], b = t[a1 - 1], L = b - a;
      const n = Math.max(1, pyRound(L / length));
      const edges = linspace(a, b, n + 1);
      const segMid = mid.slice(a0, a1);
      const X = g.slice(a0, a1).map((r) => r[m.x]), Y = g.slice(a0, a1).map((r) => r[m.y]), Z = g.slice(a0, a1).map((r) => r[m.z]);
      for (let k = 0; k < n; k++) {
        const c0 = edges[k], c1 = edges[k + 1], cm = (c0 + c1) / 2;
        const rec = { HOLEID: h, FROM: c0, TO: c1, LENGTH: c1 - c0 };
        if (segMid.length === 1) { rec.X = X[0]; rec.Y = Y[0]; rec.Z = Z[0]; }
        else { rec.X = interp(cm, segMid, X); rec.Y = interp(cm, segMid, Y); rec.Z = interp(cm, segMid, Z); }
        const ov = range(a1 - a0).map((j) => Math.max(0, Math.min(t[a0 + j], c1) - Math.max(f[a0 + j], c0)));
        for (const v of variables) {
          let wl = 0, s = 0;
          for (let j = 0; j < ov.length; j++) { const val = g[a0 + j][v]; if (isNum(val) && ov[j] > 0) { wl += ov[j]; s += val * ov[j]; } }
          rec[v] = wl >= minCov * (c1 - c0) ? s / wl : NaN;
        }
        rec.DOMAIN = dom[a0];
        out.push(rec);
      }
    }
    g0 = g1;
  }
  return out;
}

function metalConservation(rows, comp, from, to, variables) {
  return variables.map((v) => {
    let s = 0, w = 0, sc = 0, wc = 0;
    for (const r of rows) { const l = r[to] - r[from]; if (l > 0 && isNum(r[v])) { s += r[v] * l; w += l; } }
    for (const c of comp) if (isNum(c[v])) { sc += c[v] * c.LENGTH; wc += c.LENGTH; }
    const mr = w ? s / w : NaN, mc = wc ? sc / wc : NaN;
    return { variable: v, mean_raw_lw: mr, mean_comp_lw: mc, diff_pct: mr ? 100 * (mc - mr) / mr : NaN };
  });
}

// ------------------------------------------------------------ desagrupamento
export function cellWeights(x, y, z, size, noff = 5, zratio = null) {
  const n = x.length;
  const W = new Float64Array(n);
  const x0 = Math.min(...x), y0 = Math.min(...y), z0 = Math.min(...z);
  const cz = zratio ? size * zratio : null;
  for (let k = 0; k < noff; k++) {
    const off = size * k / noff;
    const keys = new Array(n); const cnt = new Map();
    for (let i = 0; i < n; i++) {
      const ix = Math.floor((x[i] - x0 + off) / size), iy = Math.floor((y[i] - y0 + off) / size);
      const iz = cz ? Math.floor((z[i] - z0 + cz * k / noff) / cz) : 0;
      const key = ix + "," + iy + "," + iz; keys[i] = key; cnt.set(key, (cnt.get(key) || 0) + 1);
    }
    const w = keys.map((kk) => 1 / cnt.get(kk));
    const sw = sum(w);
    for (let i = 0; i < n; i++) W[i] += w[i] * n / sw;
  }
  return Array.from(W, (v) => v / noff);
}

export function decluster(x, y, z, v, spacing, ncell = 25, noff = 5, zratio = null) {
  const ok = range(v.length).filter((i) => isNum(v[i]));
  const xs = ok.map((i) => x[i]), ys = ok.map((i) => y[i]), zs = ok.map((i) => z[i]), vs = ok.map((i) => v[i]);
  const naive = sum(vs) / vs.length;
  const ptp = (a) => Math.max(...a) - Math.min(...a);
  const s = spacing && spacing > 0 ? spacing : Math.max(ptp(xs), ptp(ys)) / 20;
  const sizes = linspace(s / 4, 4 * s, ncell);
  const means = sizes.map((c) => { const w = cellWeights(xs, ys, zs, c, noff, zratio); let a = 0; for (let i = 0; i < w.length; i++) a += w[i] * vs[i]; return a / sum(w); });
  const lo = Math.min(...means), hi = Math.max(...means);
  const sd = Math.sqrt(vs.reduce((a, b) => a + (b - naive) ** 2, 0) / vs.length);
  const spread = Math.max(hi, naive) - Math.min(lo, naive);
  let best, mode;
  if (spread < 0.05 * sd) {
    best = 0; let bd = Infinity; sizes.forEach((c, i) => { const dd = Math.abs(c - s); if (dd < bd) { bd = dd; best = i; } });
    mode = "neutro";
  } else if (naive - lo >= hi - naive) { best = means.indexOf(lo); mode = "min"; } else { best = means.indexOf(hi); mode = "max"; }
  const size = sizes[best];
  const weights = cellWeights(x, y, z, size, noff, zratio);
  return { sizes, means, naive, best_size: size, declustered_mean: means[best], mode,
    at_edge: mode !== "neutro" && (best === 0 || best === sizes.length - 1),
    diff_pct: means[best] ? 100 * (naive - means[best]) / means[best] : NaN, weights };
}

// ------------------------------------------------------------------ extremos
const br = (v, nd = 1) => v.toFixed(nd).replace(".", ",");

export function decileAnalysis(xIn) {
  const x = xIn.filter(isNum).sort((a, b) => a - b);
  const n = x.length, total = sum(x);
  const dec = [];
  for (let k = 0; k < 10; k++) {
    const a = pyRound(k * n / 10), b = pyRound((k + 1) * n / 10);
    const seg = x.slice(a, b);
    dec.push({ decile: k + 1, min: b > a ? x[a] : NaN, max: b > a ? x[b - 1] : NaN, mean: b > a ? sum(seg) / seg.length : NaN,
      metal_pct: total ? 100 * sum(seg) / total : NaN });
  }
  const a0 = pyRound(9 * n / 10);
  const xt = x.slice(a0), mm = xt.length;
  const pct = [];
  for (let k = 0; k < 10; k++) {
    const a = pyRound(k * mm / 10), b = pyRound((k + 1) * mm / 10);
    pct.push({ percentile: 91 + k, metal_pct: total && b > a ? 100 * sum(xt.slice(a, b)) / total : NaN, max: b > a ? xt[b - 1] : NaN });
  }
  return [dec, pct];
}

export function capEffect(x, cap) {
  const n = x.length;
  const xc = x.map((v) => Math.min(v, cap));
  const m0 = sum(x) / n, m1 = sum(xc) / n;
  const s0 = Math.sqrt(x.reduce((a, v) => a + (v - m0) ** 2, 0) / n);
  const s1 = Math.sqrt(xc.reduce((a, v) => a + (v - m1) ** 2, 0) / n);
  return { cap, n_capped: x.filter((v) => v > cap).length, metal_loss_pct: m0 ? 100 * (m0 - m1) / m0 : NaN,
    mean_before: m0, mean_after: m1, cv_before: m0 ? s0 / m0 : NaN, cv_after: m1 ? s1 / m1 : NaN };
}

export function analyseOutliers(xIn, cfg) {
  const x = xIn.filter(isNum);
  if (x.length < 20) return null;
  const [dec, pct] = decileAnalysis(x);
  const sorted = [...x].sort((a, b) => a - b);
  const table = cfg.cap_percentiles.map((p) => ({ ...capEffect(x, quantileSorted(sorted, p / 100)), percentile: p }));
  const m = sum(x) / x.length, med = quantileSorted(sorted, 0.5);
  const skewPos = m > med;
  const topDec = dec[9].metal_pct, topPct = pct[9].metal_pct;
  const ratio = dec[8].mean ? dec[9].mean / dec[8].mean : NaN;
  const reasons = [];
  if (topDec > cfg.parrish_top_decile) reasons.push(`decil superior com ${br(topDec)}% do metal`);
  if (topPct > cfg.parrish_top_percentile) reasons.push(`percentil superior com ${br(topPct)}% do metal`);
  if (ratio > cfg.parrish_ratio) reasons.push(`média do decil 10 igual a ${br(ratio, 2)} vezes a do decil 9`);
  const needs = skewPos && reasons.length > 0;
  let suggestion = null;
  if (needs) {
    const byP = {}; table.forEach((t) => { byP[t.percentile] = t; });
    let cand = byP[99] || table[table.length - 2];
    if (cand.metal_loss_pct > 5 && byP[99.5]) cand = byP[99.5];
    suggestion = cand;
  }
  return { deciles: dec, top_percentiles: pct, cap_table: table, skew_positive: skewPos, needs_cap: needs, reasons, suggestion };
}

// -------------------------------------------------------------------- espacial
function spacing(rows, hole, x, y) {
  const pos = new Map();
  for (const r of rows) {
    const k = hole ? r[hole] : `${r[x]}|${r[y]}`;
    if (!pos.has(k)) pos.set(k, { sx: 0, sy: 0, nx: 0, ny: 0 });
    const p = pos.get(k);
    if (isNum(r[x])) { p.sx += r[x]; p.nx++; }
    if (isNum(r[y])) { p.sy += r[y]; p.ny++; }
  }
  const pts = [...pos.values()].map((p) => [p.sx / p.nx, p.sy / p.ny]);
  if (pts.length < 3) return null;
  const nn = pts.map((p, i) => {
    let best = Infinity;
    for (let j = 0; j < pts.length; j++) if (j !== i) { const d = Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]); if (d < best) best = d; }
    return best;
  });
  const s = [...nn].sort((a, b) => a - b);
  return { n_holes: pts.length, nn, median: quantileSorted(s, 0.5), mean: sum(nn) / nn.length, p10: quantileSorted(s, 0.1),
    p90: quantileSorted(s, 0.9), min: s[0], max: s[s.length - 1], points: pts };
}

export function swath(coordIn, vIn, wIn, nslices = 15, minWidth = null) {
  const c = [], v = [], w = [];
  for (let i = 0; i < vIn.length; i++) if (isNum(vIn[i]) && isNum(coordIn[i])) { c.push(coordIn[i]); v.push(vIn[i]); w.push(wIn ? wIn[i] : 1); }
  if (v.length < 10) return null;
  const lo = Math.min(...c), hi = Math.max(...c);
  if (hi <= lo) return null;
  if (minWidth && (hi - lo) / nslices < minWidth) nslices = Math.max(3, Math.floor((hi - lo) / minWidth));
  const edges = range(nslices + 1).map((i) => lo + i * ((hi - lo) / nslices)); edges[nslices] = hi;
  const acc = range(nslices).map(() => ({ n: 0, s: 0, sw: 0, w: 0 }));
  for (let i = 0; i < c.length; i++) {
    let lo2 = 0, hi2 = edges.length; // número de bordas <= x
    while (lo2 < hi2) { const mid = (lo2 + hi2) >> 1; if (edges[mid] <= c[i]) lo2 = mid + 1; else hi2 = mid; }
    const k = Math.min(nslices - 1, Math.max(0, lo2 - 1));
    const a = acc[k]; a.n++; a.s += v[i]; a.sw += v[i] * w[i]; a.w += w[i];
  }
  const centers = range(nslices).map((k) => (edges[k] + edges[k + 1]) / 2);
  const naive = acc.map((a) => (a.n >= 5 ? a.s / a.n : NaN));
  const dec = acc.map((a) => (a.n >= 5 ? a.sw / a.w : NaN));
  const count = acc.map((a) => a.n);
  let trend = null;
  const gi = range(nslices).filter((k) => isNum(dec[k]));
  if (gi.length >= 4) {
    const xs = gi.map((k) => centers[k]), ys = gi.map((k) => dec[k]);
    const mx = sum(xs) / xs.length, my = sum(ys) / ys.length;
    let sxy = 0, sxx = 0; xs.forEach((xx, i) => { sxy += (xx - mx) * (ys[i] - my); sxx += (xx - mx) ** 2; });
    const slope = sxy / sxx, icpt = my - slope * mx;
    let ssr = 0, sst = 0; xs.forEach((xx, i) => { ssr += (ys[i] - (slope * xx + icpt)) ** 2; sst += (ys[i] - my) ** 2; });
    const r2 = sst > 0 ? 1 - ssr / sst : 0;
    const meanAll = sum(v.map((vv, i) => vv * w[i])) / sum(w);
    const change = Math.abs(slope) * (Math.max(...xs) - Math.min(...xs));
    trend = { slope, r2, change_pct: meanAll ? 100 * change / Math.abs(meanAll) : NaN };
  }
  return { centers, naive, declustered: dec, count, trend };
}

export function contacts(comp, v, maxDist = 20, binw = 2, tol = 0.01) {
  const d = comp.filter((r) => isNum(r.FROM) && isNum(r.TO));
  const idx = range(d.length).sort((a, b) => cmpHole(d[a].HOLEID, d[b].HOLEID) || (d[a].FROM - d[b].FROM) || (a - b));
  const acc = new Map();
  let g0 = 0;
  while (g0 < idx.length) {
    const h = d[idx[g0]].HOLEID;
    let g1 = g0; while (g1 < idx.length && d[idx[g1]].HOLEID === h) g1++;
    const g = idx.slice(g0, g1).map((i) => d[i]);
    const f = g.map((r) => r.FROM), t = g.map((r) => r.TO), dom = g.map((r) => String(r.DOMAIN)), val = g.map((r) => r[v]);
    const mid = f.map((x, i) => (x + t[i]) / 2);
    for (let k = 1; k < g.length; k++) {
      if (dom[k] === dom[k - 1] || Math.abs(f[k] - t[k - 1]) > tol) continue;
      const c = f[k], A = dom[k - 1], B = dom[k];
      const pair = [A, B].sort();
      const key = pair.join("\u0000");
      const sign = A === pair[0] && B === pair[1] ? 1 : -1;
      if (!acc.has(key)) acc.set(key, { pair, list: [] });
      const L = acc.get(key).list;
      let j = k - 1;
      while (j >= 0 && dom[j] === A && c - mid[j] <= maxDist) { if (isNum(val[j])) L.push([sign * -(c - mid[j]), val[j]]); j--; }
      j = k;
      while (j < g.length && dom[j] === B && mid[j] - c <= maxDist) { if (isNum(val[j])) L.push([sign * (mid[j] - c), val[j]]); j++; }
    }
    g0 = g1;
  }
  const nEdges = Math.ceil((maxDist + binw / 2 + maxDist) / binw);
  const edges = range(nEdges).map((i) => -maxDist + i * binw);
  const res = [];
  const keys = [...acc.keys()].sort((a, b) => { const pa = acc.get(a).pair, pb = acc.get(b).pair; return pa[0] < pb[0] ? -1 : pa[0] > pb[0] ? 1 : pa[1] < pb[1] ? -1 : pa[1] > pb[1] ? 1 : 0; });
  for (const key of keys) {
    const { pair, list } = acc.get(key);
    if (list.length < 20) continue;
    const meanIn = (a, b) => { let s = 0, n = 0; for (const [dd, vv] of list) if (dd >= a && dd < b) { s += vv; n++; } return n >= 3 ? s / n : NaN; };
    const centers = [], means = [], counts = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i], b = edges[i + 1];
      let s = 0, n = 0; for (const [dd, vv] of list) if (dd >= a && dd < b) { s += vv; n++; }
      centers.push((a + b) / 2); counts.push(n); means.push(n >= 3 ? s / n : NaN);
    }
    const nearA = meanIn(-2 * binw, 0), nearB = meanIn(0, 2 * binw);
    const farA = meanIn(-maxDist, -2 * binw), farB = meanIn(2 * binw, maxDist);
    const jump = Math.abs(nearB - nearA);
    const grad = (Math.abs(nearA - farA) + Math.abs(farB - nearB)) / 2;
    const kind = !(isNum(jump) && isNum(grad)) ? "indefinido" : jump > 2 * grad ? "abrupto" : "gradacional";
    res.push({ pair, n: list.length, centers, means, counts, jump, gradient: grad, kind });
  }
  return res;
}

// ------------------------------------------------------------------ variografia
export function sph(h, a) { if (h >= a) return 1; const r = Math.max(0, h / a); return 1.5 * r - 0.5 * r * r * r; }

export function experimental(pts, names, p) {
  // pts: [{X,Y,Z,H,V:[...]}]
  const { lag, nlags, lagTol, azimuths, angTol, bandwidth, dipTol, dhLag, dhNlags } = p;
  const nv = names.length;
  const series = ["DH", "OMNI", ...azimuths.map((a) => "AZ" + (Number.isInteger(a) ? a : a))];
  const nl = { DH: dhNlags }; series.slice(1).forEach((s) => { nl[s] = nlags; });
  const acc = {};
  for (const s of series) acc[s] = { n: new Float64Array(nl[s] + 1), h: new Float64Array(nl[s] + 1),
    sq: range(nv).map(() => new Float64Array(nl[s] + 1)), nv: range(nv).map(() => new Float64Array(nl[s] + 1)) };
  const hmax = lag * (nlags + 0.5), dhmax = dhLag * (dhNlags + 0.5), rmax = Math.max(hmax, dhmax);
  const tanDip = Math.tan(dipTol * Math.PI / 180), cosTol = Math.cos(angTol * Math.PI / 180);
  const dirs = azimuths.map((a) => { const r = a * Math.PI / 180; return [Math.sin(r), Math.cos(r)]; });
  const n = pts.length;
  const add = (a, k, h, Vi, Vj) => {
    a.n[k]++; a.h[k] += h;
    for (let q = 0; q < nv; q++) { const vi = Vi[q], vj = Vj[q]; if (vi === vi && vj === vj) { const dd = vj - vi; a.sq[q][k] += dd * dd; a.nv[q][k]++; } }
  };
  for (let i = 0; i < n - 1; i++) {
    const P = pts[i];
    for (let j = i + 1; j < n; j++) {
      const Q = pts[j];
      const dx = Q.X - P.X, dy = Q.Y - P.Y, dz = Q.Z - P.Z;
      const hh2 = dx * dx + dy * dy, h = Math.sqrt(hh2 + dz * dz);
      if (!(h <= rmax)) continue;
      if (Q.H === P.H) {
        const k = Math.floor(h / dhLag + 0.5);
        if (k >= 1 && k <= dhNlags && Math.abs(h - k * dhLag) <= lagTol * dhLag) add(acc.DH, k, h, P.V, Q.V);
      }
      const hh = Math.sqrt(hh2);
      if (Math.abs(dz) <= hh * tanDip) {
        const k = Math.floor(hh / lag + 0.5);
        if (k >= 1 && k <= nlags && Math.abs(hh - k * lag) <= lagTol * lag) {
          add(acc.OMNI, k, hh, P.V, Q.V);
          for (let s = 0; s < dirs.length; s++) {
            const [ux, uy] = dirs[s];
            const proj = dx * ux + dy * uy, perp = Math.abs(dx * uy - dy * ux);
            const cosang = Math.abs(proj) / (hh > 0 ? hh : 1);
            if (cosang >= cosTol && perp <= bandwidth) add(acc[series[s + 2]], k, hh, P.V, Q.V);
          }
        }
      }
    }
  }
  const out = {};
  for (const s of series) {
    const a = acc[s]; out[s] = {};
    names.forEach((name, q) => {
      const H = [], G = [], N = [];
      for (let k = 1; k < a.n.length; k++) if (a.nv[q][k] > 0) { H.push(a.h[k] / a.n[k]); G.push(a.sq[q][k] / (2 * a.nv[q][k])); N.push(a.nv[q][k]); }
      out[s][name] = { h: H, gamma: G, npairs: N };
    });
  }
  return out;
}

export function fitSpherical(hIn, gIn, nIn, nugget = null, ngrid = 150) {
  const h = [], g = [], n = [];
  for (let i = 0; i < hIn.length; i++) if (nIn[i] > 0 && isNum(gIn[i]) && hIn[i] > 0) { h.push(hIn[i]); g.push(gIn[i]); n.push(nIn[i]); }
  if (h.length < 3) return null;
  const w = h.map((hh, i) => n[i] / hh);
  const amin = Math.min(...h) * 0.5, amax = Math.max(...h) * 1.5;
  let best = null;
  for (const a of linspace(amin, amax, ngrid)) {
    const s = h.map((hh) => sph(hh, a));
    let c0, c;
    if (nugget === null) {
      let A11 = 0, A12 = 0, A22 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < h.length; i++) { A11 += w[i]; A12 += w[i] * s[i]; A22 += w[i] * s[i] * s[i]; b1 += w[i] * g[i]; b2 += w[i] * s[i] * g[i]; }
      const det = A11 * A22 - A12 * A12;
      if (Math.abs(det) < 1e-12) continue;
      c0 = (b1 * A22 - A12 * b2) / det; c = (A11 * b2 - A12 * b1) / det;
      if (c0 < 0) { c0 = 0; c = b2 / A22; }
      if (c < 0) { c = 0; c0 = b1 / A11; }
    } else {
      c0 = nugget;
      let num = 0, den = 0; for (let i = 0; i < h.length; i++) { num += w[i] * s[i] * (g[i] - c0); den += w[i] * s[i] * s[i]; }
      c = den > 0 ? Math.max(0, num / den) : 0;
    }
    let err = 0; for (let i = 0; i < h.length; i++) err += w[i] * (g[i] - c0 - c * s[i]) ** 2;
    if (best === null || err < best.wsse * (1 - 1e-9)) best = { nugget: c0, sill: c, range: a, wsse: err };
  }
  if (best) { const tot = best.nugget + best.sill; best.rel_nugget = tot > 0 ? best.nugget / tot : NaN; }
  return best;
}

// ------------------------------------------------------------------ orquestração
export function runEDA(rowsIn, mappingIn, cfgIn = {}, progress = () => {}) {
  const cfg = { ...DEFAULTS, ...cfgIn };
  const say = (m, p) => progress(m, p);
  const m = { ...mappingIn };
  const reserved = new Set([m.hole, m.x, m.y, m.z, m.from, m.to, m.domain, m.litho].filter(Boolean));
  const variables = (m.variables || []).filter((v) => !reserved.has(v));
  const up = variables.map((v) => v.toUpperCase());
  const primary = m.primary && variables.includes(m.primary) ? m.primary : (up.includes("FE") ? variables[up.indexOf("FE")] : variables[0]);
  const R = { mapping: { ...m, variables, primary }, config: cfg };
  const headers = Object.keys(rowsIn[0] || {});

  say("Limpando códigos de sem dado e valores abaixo do LD", 5);
  const rows = rowsIn.map((r) => ({ ...r }));
  for (const r of rows) for (const c of [m.x, m.y, m.z, m.from, m.to]) if (c) r[c] = toNum(r[c]);
  for (const r of rows) { if (m.hole) r[m.hole] = r[m.hole] === undefined || r[m.hole] === null ? "" : r[m.hole]; }
  R.sentinels = applySentinels(rows, variables, cfg.sentinels, cfg.ld_negative_max);
  R.n_rows = rows.length;
  R.n_holes = m.hole ? new Set(rows.map((r) => r[m.hole])).size : null;

  say("Consistência do banco", 12);
  R.missing = missingTable(rows, variables);
  R.duplicates = duplicates(rows, headers, m.hole, m.from);
  const exactSet = new Set(R.duplicates.exact_idx);
  R.intervals = intervals(rows, range(rows.length).filter((i) => !exactSet.has(i)), m.hole, m.from, m.to, cfg.gap_tol);
  R.ranges = rangesCheck(rows, variables, cfg.limits);
  R.closure = closure(rows, variables, cfg.closure_factors, cfg.closure_range, m.domain);
  R.dup_coords = duplicateCoordinates(rows, m.x, m.y, m.z, variables);
  R.lengths = sampleLengths(rows, m.from, m.to);

  const drop = new Set(R.duplicates.exact_idx);
  if (R.intervals) { R.intervals.invalid_idx.forEach((i) => drop.add(i)); R.intervals.overlap_list.forEach((o) => drop.add(o.idx)); }
  const domCol = m.domain || "_DOM";
  const clean = rows.filter((_, i) => !drop.has(i)).map((r) => ({ ...r }));
  for (const rr of R.ranges) for (const r of clean) { const x = r[rr.variable]; if (isNum(x) && (x < rr.min_allowed || x > rr.max_allowed)) r[rr.variable] = NaN; }
  for (const r of clean) r[domCol] = m.domain ? domStr(r[domCol]) : "TODOS";
  R.n_removed = drop.size;

  if (R.lengths) {
    const within = {};
    const byDom = groupBy(clean, (r) => r[domCol]);
    for (const [d, g] of byDom) for (const v of variables) {
      const a = [], b = [];
      for (const r of g) { const l = r[m.to] - r[m.from]; if (isNum(l) && isNum(r[v])) { a.push(l); b.push(r[v]); } }
      if (a.length > 30) { const c = pearson(a, b); if (isNum(c)) { within[v] = within[v] || {}; within[v][d] = c; } }
    }
    R.lengths.corr_within_domain = within;
  }

  say("Compositagem best-fit", 22);
  let comp;
  if (m.from && m.to) {
    const Lc = cfg.composite_length || R.lengths.mode;
    comp = bestFit(clean, { ...m, domain: domCol }, variables, Lc, cfg.composite_min_coverage, cfg.gap_tol);
    const L = comp.map((c) => c.LENGTH);
    R.composite = { length: Lc, n: comp.length, conservation: metalConservation(clean, comp, m.from, m.to, variables),
      length_min: Math.min(...L), length_max: Math.max(...L) };
  } else {
    comp = clean.map((r, i) => { const c = { HOLEID: m.hole ? r[m.hole] : i, X: r[m.x], Y: r[m.y], Z: r[m.z], LENGTH: 1, DOMAIN: r[domCol] }; variables.forEach((v) => { c[v] = r[v]; }); return c; });
    R.composite = null;
  }
  const domains = [...new Set(comp.map((c) => String(c.DOMAIN)))].sort();
  R.domains = domains;

  say("Espaçamento entre furos", 30);
  const sp = spacing(clean, m.hole, m.x, m.y);
  R.spacing = sp ? { n_holes: sp.n_holes, median: sp.median, mean: sp.mean, p10: sp.p10, p90: sp.p90, min: sp.min, max: sp.max } : null;
  R._nn = sp ? sp.nn : null;
  const sMed = sp ? sp.median : null;

  say("Desagrupamento por domínio", 38);
  comp.forEach((c) => { c.W = 1; });
  R.decluster = {};
  const compBy = new Map(domains.map((d) => [d, comp.filter((c) => c.DOMAIN === d)]));
  for (const d of domains) {
    const sub = compBy.get(d);
    if (sub.length < 20 || sub.filter((c) => isNum(c[primary])).length < 20) continue;
    const res = decluster(sub.map((c) => c.X), sub.map((c) => c.Y), sub.map((c) => c.Z), sub.map((c) => c[primary]), sMed,
      cfg.decluster_ncell, cfg.decluster_offsets, cfg.decluster_zratio);
    sub.forEach((c, i) => { c.W = res.weights[i]; });
    delete res.weights;
    R.decluster[d] = res;
  }

  say("Estatística descritiva", 48);
  R.stats = { raw: {}, comp: {}, decl: {} };
  const cleanBy = groupBy(clean, (r) => r[domCol]);
  for (const d of [...domains, "TODOS"]) {
    const rr = d === "TODOS" ? clean : (cleanBy.get(d) || []);
    const cc = d === "TODOS" ? comp : compBy.get(d);
    R.stats.raw[d] = {}; R.stats.comp[d] = {}; R.stats.decl[d] = {};
    const Lraw = m.from && m.to ? rr.map((r) => r[m.to] - r[m.from]) : null;
    for (const v of variables) {
      R.stats.raw[d][v] = describe(rr.map((r) => r[v]), Lraw);
      R.stats.comp[d][v] = describe(cc.map((c) => c[v]));
      R.stats.decl[d][v] = describe(cc.map((c) => c[v]), cc.map((c) => c.W));
    }
  }

  say("Correlações", 55);
  R.corr = { pearson: correlation(comp, variables), spearman: correlation(comp, variables, "spearman"), by_domain: {} };
  for (const d of domains) R.corr.by_domain[d] = correlation(compBy.get(d), variables);

  say("Valores extremos", 60);
  R.outliers = {};
  for (const d of domains) { R.outliers[d] = {}; for (const v of variables) R.outliers[d][v] = analyseOutliers(compBy.get(d).map((c) => c[v]), cfg); }

  say("Swath plots", 66);
  const dzMin = R.composite ? 2 * R.composite.length : null;
  R.swath = {};
  for (const d of domains) {
    const sub = compBy.get(d); R.swath[d] = {};
    const W = sub.map((c) => c.W);
    for (const v of variables) {
      const vv = sub.map((c) => c[v]);
      R.swath[d][v] = {};
      for (const ax of ["X", "Y", "Z"]) R.swath[d][v][ax] = swath(sub.map((c) => c[ax]), vv, W, cfg.swath_n, ax !== "Z" ? sMed : dzMin);
    }
  }

  say("Contatos entre domínios", 72);
  R.contacts = {};
  if (m.from && m.to && domains.length > 1) for (const v of variables) R.contacts[v] = contacts(comp, v, cfg.contact_max_dist, cfg.contact_bin, cfg.gap_tol);

  say("Variografia experimental", 78);
  const ptp = (a) => Math.max(...a) - Math.min(...a);
  const lag = cfg.vario_lag || (sMed ? Math.round(sMed / 2 * 10) / 10 : Math.max(ptp(comp.map((c) => c.X)), ptp(comp.map((c) => c.Y))) / 20);
  const dhLag = R.composite ? R.composite.length : lag / 10;
  const bw = cfg.vario_bandwidth || 2 * lag;
  R.vario_params = { lag, nlags: cfg.vario_nlags, dh_lag: dhLag, dh_nlags: 20, ang_tol: cfg.vario_ang_tol, dip_tol: cfg.vario_dip_tol,
    bandwidth: bw, azimuths: cfg.vario_azimuths };
  R.vario = {}; R.vario_fit = {};
  domains.forEach((d, di) => {
    let sub = compBy.get(d);
    if (sub.length < cfg.min_samples_domain) return;
    const stride = Math.max(1, Math.ceil(sub.length / cfg.vario_max_pairs_samples));
    if (stride > 1) { // furos inteiros, um a cada "stride", para não quebrar o down-hole
      const order = []; const seen = new Set();
      for (const c of sub) if (!seen.has(c.HOLEID)) { seen.add(c.HOLEID); order.push(c.HOLEID); }
      const keep = new Set(order.filter((_, i) => i % stride === 0));
      sub = sub.filter((c) => keep.has(c.HOLEID));
    }
    say(`Variografia: ${d}`, 78 + Math.round(18 * di / domains.length));
    const pts = sub.map((c) => ({ X: c.X, Y: c.Y, Z: c.Z, H: String(c.HOLEID), V: variables.map((v) => (isNum(c[v]) ? c[v] : NaN)) }));
    const ex = experimental(pts, variables, { lag, nlags: cfg.vario_nlags, lagTol: cfg.vario_lag_tol, azimuths: cfg.vario_azimuths,
      angTol: cfg.vario_ang_tol, bandwidth: bw, dipTol: cfg.vario_dip_tol, dhLag, dhNlags: 20 });
    ex.stride = stride;
    R.vario[d] = ex; R.vario_fit[d] = {};
    for (const v of variables) {
      const dh = ex.DH[v];
      const fdh = fitSpherical(dh.h, dh.gamma, dh.npairs);
      const nug = fdh ? fdh.nugget : null;
      const om = ex.OMNI[v];
      const fom = fitSpherical(om.h, om.gamma, om.npairs, nug);
      const dirs = {};
      for (const az of cfg.vario_azimuths) { const key = "AZ" + az; const e = ex[key][v]; dirs[key] = fitSpherical(e.h, e.gamma, e.npairs, nug); }
      R.vario_fit[d][v] = { downhole: fdh, omni: fom, directional: dirs, variance: R.stats.decl[d][v].var };
    }
  });

  say("Checklist de validação", 97);
  const ctx = { R, cfg, m, variables, primary };
  R.checks = buildChecks(ctx);
  R.verdict = verdict(R.checks);
  R.recommendations = recommendations(ctx);
  R.variables = variables; R.primary = primary;
  say("Pronto", 100);
  return { results: R, comp, clean: clean.map((r) => slimRow(r, m, domCol, variables)) };
}

function slimRow(r, m, domCol, variables) {
  const o = { HOLEID: m.hole ? r[m.hole] : "", X: r[m.x], Y: r[m.y], Z: r[m.z], DOMAIN: r[domCol] };
  if (m.from && m.to) { o.FROM = r[m.from]; o.TO = r[m.to]; }
  for (const v of variables) o[v] = r[v];
  return o;
}

function groupBy(arr, key) {
  const mp = new Map();
  for (const a of arr) { const k = key(a); if (!mp.has(k)) mp.set(k, []); mp.get(k).push(a); }
  return mp;
}

// ------------------------------------------------------------------- checklist
function buildChecks({ R, cfg, m, variables, primary }) {
  const C = [];
  const add = (categoria, item, status, detalhe, recomendacao = "") => C.push({ categoria, item, status, detalhe, recomendacao });
  const missRoles = ["hole", "x", "y", "z"].filter((r) => !m[r]);
  if (missRoles.length) add("Banco", "Colunas obrigatórias", CRITICO, "Faltam: " + missRoles.join(", "), "Mapear furo e coordenadas X, Y, Z das amostras (desurvey feito).");
  else {
    const extra = m.from && m.to ? "" : " Sem FROM/TO: compositagem e contatos ficam de fora.";
    add("Banco", "Colunas obrigatórias", extra ? ATENCAO : OK, `${R.n_rows} amostras, ${R.n_holes} furos, ${variables.length} variáveis.${extra}`);
  }
  const d = R.duplicates;
  let st = d.exact === 0 && d.same_from === 0 ? OK : ATENCAO;
  add("Banco", "Registros duplicados", st, `${pl(d.exact, "linha idêntica", "linhas idênticas")} e ${d.same_from} com mesmo furo e FROM.`,
    st !== OK ? "Linhas idênticas foram removidas na análise. Mesmo furo e FROM com teores diferentes pede conferência no laboratório." : "");
  const iv = R.intervals;
  if (iv) {
    add("Banco", "Intervalos com FROM >= TO", iv.invalid ? CRITICO : OK, `${pl(iv.invalid, "intervalo", "intervalos")} com comprimento nulo ou negativo.`,
      iv.invalid ? "Corrigir no banco de origem antes de compositar." : "");
    const holesOv = [...new Set(iv.overlap_list.map((o) => String(o.hole)))].sort();
    add("Banco", "Sobreposição de intervalos", iv.overlaps ? CRITICO : OK, pl(iv.overlaps, "sobreposição", "sobreposições") + (iv.overlaps ? " em " + holesOv.join(", ") : "") + ".",
      iv.overlaps ? "Sobreposição duplica metal na compositagem. Corrigir antes de estimar." : "");
    st = iv.gap_pct < cfg.gap_warn ? OK : ATENCAO;
    add("Banco", "Lacunas de amostragem", st, `${pl(iv.gaps, "lacuna", "lacunas")} somando ${fmt(iv.gap_length, 1)} m (${fmt(iv.gap_pct, 2)}% do comprimento amostrado).`,
      iv.gaps ? "Verificar se são trechos sem recuperação, não amostrados ou amostras perdidas. Lacuna não é teor zero." : "");
  }
  const sent = R.sentinels.filter((s) => s.sentinels || s.below_ld || s.other_negative || s.non_numeric);
  if (sent.length) {
    const txt = sent.map((s) => `${s.variable}: ${pl(s.sentinels, "código", "códigos")} de sem dado, ${s.below_ld} abaixo do LD` + (s.other_negative ? `, ${s.other_negative} negativos sem padrão` : "")).join("; ");
    add("Banco", "Códigos especiais e limite de detecção", ATENCAO, txt + ".", "Códigos (-99, -999...) viraram ausente; valores abaixo do LD foram substituídos por LD/2. Confirmar a convenção do laboratório.");
  } else add("Banco", "Códigos especiais e limite de detecção", OK, "Nenhum código especial encontrado.");
  const worst = R.missing.reduce((a, b) => (b.missing_pct > a.missing_pct ? b : a));
  const badM = R.missing.filter((r) => r.missing_pct >= cfg.missing_warn);
  st = !badM.length ? OK : worst.missing_pct >= cfg.missing_crit ? CRITICO : ATENCAO;
  add("Banco", "Valores ausentes", st, R.missing.map((r) => `${r.variable} ${fmt(r.missing_pct, 1)}%`).join("; ") + ".",
    st !== OK ? "Variável com muita falha não deve ser estimada com o mesmo plano de busca das demais; avaliar cokrigagem ou regressão." : "");
  const out = R.ranges.filter((r) => r.n_out);
  add("Banco", "Limites físicos", out.length ? CRITICO : OK,
    out.length ? out.map((r) => `${r.variable}: ${pl(r.n_out, "valor", "valores")} fora de [${fmt(r.min_allowed, 1)}; ${fmt(r.max_allowed, 1)}] (${r.values.slice(0, 5).map((x) => fmt(x)).join(", ")})`).join("; ") + "." : "Todos os teores dentro dos limites físicos.",
    out.length ? "Valores impossíveis foram anulados na análise. Corrigir na origem (provável erro de digitação)." : "");
  const cl = R.closure;
  if (cl) {
    st = cl.pct_out < cfg.closure_warn ? OK : cl.pct_out >= cfg.closure_crit ? CRITICO : ATENCAO;
    const [lo, hi] = cl.range;
    const bd = Object.entries(cl.by_domain || {}).sort((a, b) => b[1].pct_out - a[1].pct_out);
    add("Banco", "Fechamento químico", st,
      `${cl.n_out} de ${cl.n_valid} amostras (${fmt(cl.pct_out, 1)}%) fora de ${fmt(lo, 0)}-${fmt(hi, 0)}%. Soma média ${fmt(cl.mean_total)}%. Óxidos: ${cl.variables.join(", ")}.`
      + (bd.length ? " Fora da faixa por domínio: " + bd.map(([dd, b]) => `${dd} ${fmt(b.pct_out, 1)}% (soma média ${fmt(b.mean)}%)`).join("; ") + "." : ""),
      cl.n_out ? "Separar erro de laboratório de litologia com componentes não analisados (K2O, MgO no filito, por exemplo)." : "");
  }
  const dc = R.dup_coords;
  if (dc.n) add("Banco", "Coordenadas repetidas", dc.conflicting ? ATENCAO : OK, `${dc.n} amostras com XYZ repetido, ${dc.conflicting || 0} com teores diferentes.`,
    "Furos gêmeos ou erro de desurvey. Na krigagem, pontos coincidentes tornam o sistema singular.");
  const L = R.lengths;
  if (L) {
    const strong = [];
    for (const [v, dd] of Object.entries(L.corr_within_domain || {})) for (const [dm, r] of Object.entries(dd)) if (Math.abs(r) >= cfg.length_grade_corr_warn) strong.push([v, dm, r]);
    add("Suporte", "Comprimento de amostra", strong.length ? ATENCAO : OK,
      `Comprimentos de ${fmt(L.min)} a ${fmt(L.max)} m, moda ${fmt(L.mode)} m (${fmt(L.pct_mode, 0)}% das amostras).`
      + (strong.length ? " Correlação comprimento x teor dentro do domínio: " + strong.map(([v, dm, r]) => `${v} em ${dm} r = ${fmt(r)}`).join("; ") + "." : ""),
      strong.length ? "Comprimento correlacionado com teor indica protocolo diferente por tipo de material; compositar é obrigatório." : "Compositar no comprimento da moda.");
  }
  const cp = R.composite;
  if (cp) {
    const w = cp.conservation.reduce((a, b) => ((isNum(b.diff_pct) ? Math.abs(b.diff_pct) : 0) > (isNum(a.diff_pct) ? Math.abs(a.diff_pct) : 0) ? b : a));
    st = Math.abs(w.diff_pct) <= cfg.metal_conservation_tol ? OK : ATENCAO;
    add("Suporte", "Compositagem best-fit", st,
      `${cp.n} compostos de ${fmt(cp.length)} m nominais (efetivos de ${fmt(cp.length_min)} a ${fmt(cp.length_max)} m). Maior diferença de média ponderada: ${w.variable} ${fmt(w.diff_pct, 3)}%.`,
      st === OK ? "" : "Diferença acima da tolerância: conferir lacunas e cobertura mínima dos compostos.");
  }
  for (const dm of R.domains) {
    const n = R.stats.comp[dm][primary].n || 0;
    st = n < cfg.min_samples_domain ? CRITICO : n < cfg.warn_samples_domain ? ATENCAO : OK;
    add("Domínios", `Amostras no domínio ${dm}`, st, `${n} compostos com ${primary}.`,
      st !== OK ? "Poucos dados para variografia própria; agrupar com domínio semelhante ou usar variograma emprestado com justificativa." : "");
  }
  for (const dm of R.domains) for (const v of variables) {
    const s = R.stats.comp[dm][v];
    if (!s.n || !isNum(s.cv)) continue;
    if (s.cv >= cfg.cv_crit) add("Distribuição", `CV de ${v} em ${dm}`, CRITICO, `CV = ${fmt(s.cv)}.`, "Distribuição muito assimétrica para krigagem ordinária direta: revisar domínio, aplicar corte ou estimar por indicadoras/lognormal.");
    else if (s.cv >= cfg.cv_warn) add("Distribuição", `CV de ${v} em ${dm}`, ATENCAO, `CV = ${fmt(s.cv)}.`, "Possível mistura de populações. Ver histograma e gráfico de probabilidade antes de fechar o domínio.");
  }
  const caps = [];
  for (const [dm, dd] of Object.entries(R.outliers)) for (const [v, o] of Object.entries(dd)) if (o && o.needs_cap) {
    const s = o.suggestion;
    caps.push(`${v} em ${dm}: corte em ${fmt(s.cap, 3)} (P${fmt(s.percentile, 1)}), ${s.n_capped} compostos, perda de ${fmt(s.metal_loss_pct, 1)}% do metal, CV ${fmt(s.cv_before)} -> ${fmt(s.cv_after)} (${o.reasons.join("; ")})`);
  }
  add("Distribuição", "Valores extremos (análise de decis de Parrish)", caps.length ? ATENCAO : OK,
    caps.length ? caps.join(". ") + "." : "Nenhuma variável pede corte pelos critérios de Parrish.",
    caps.length ? "Os cortes sugeridos são ponto de partida. Confirmar no gráfico de probabilidade e checar se os extremos formam corpo contínuo (aí é subdomínio, não corte)." : "");
  for (const [dm, res] of Object.entries(R.decluster)) {
    st = Math.abs(res.diff_pct) >= cfg.cluster_warn ? ATENCAO : OK;
    add("Agrupamento", `Desagrupamento em ${dm}`, st,
      `${primary}: média simples ${fmt(res.naive)}, desagrupada ${fmt(res.declustered_mean)} (${fmt(res.diff_pct, 1)}%), célula de ${fmt(res.best_size, 0)} m` + (res.at_edge ? " (no limite da faixa testada)" : "") + ".",
      st !== OK ? "A malha está adensada em zona " + (res.mode === "min" ? "rica" : res.mode === "max" ? "pobre" : "sem viés claro") + ". Usar a média e o histograma desagrupados como referência de validação (swath e média global)." : "");
  }
  const trends = [];
  for (const [dm, dd] of Object.entries(R.swath)) for (const [ax, sw] of Object.entries(dd[primary] || {})) {
    if (sw && sw.trend && sw.trend.r2 >= cfg.trend_r2_warn && sw.trend.change_pct >= cfg.trend_change_warn)
      trends.push(`${dm} em ${ax} (R² = ${fmt(sw.trend.r2)}, variação de ${fmt(sw.trend.change_pct, 0)}%)`);
  }
  add("Estacionaridade", `Tendência de ${primary} (swath)`, trends.length ? ATENCAO : OK,
    trends.length ? "Tendência linear em " + trends.join("; ") + "." : "Sem tendência linear forte nas três direções.",
    trends.length ? "Com tendência forte, usar vizinhança local menor, krigagem com deriva ou subdividir o domínio." : "");
  for (const c of R.contacts[primary] || []) {
    add("Domínios", `Contato ${c.pair[0]} x ${c.pair[1]}`, OK,
      `${primary}: salto de ${fmt(c.jump)} no contato contra gradiente de ${fmt(c.gradient)} nas bordas; contato ${c.kind} (${c.n} compostos).`,
      { abrupto: "Tratar como contato rígido (hard) na estimativa.", gradacional: "Contato gradacional: avaliar contato flexível (soft) com faixa de compartilhamento de amostras." }[c.kind]
      || "Poucos compostos longe do contato para classificar. Decidir pela geologia.");
  }
  const sp = R.spacing;
  for (const [dm, fits] of Object.entries(R.vario_fit)) {
    const f = fits[primary];
    if (!f || !f.downhole) continue;
    const fd = f.downhole, fo = f.omni;
    const msgs = []; st = OK;
    if (fd.rel_nugget >= cfg.nugget_warn) { st = ATENCAO; msgs.push("efeito pepita alto"); }
    const first = R.vario[dm].OMNI[primary].npairs;
    if (first.length && first[0] < 30) { st = ATENCAO; msgs.push("menos de 30 pares no primeiro lag horizontal"); }
    if (fo && sp && fo.range < sp.median) { st = ATENCAO; msgs.push("alcance horizontal menor que o espaçamento típico"); }
    add("Continuidade", `Variograma de ${primary} em ${dm}`, st,
      `Pepita relativa ${fmt(fd.rel_nugget * 100, 0)}% (down-hole), alcance down-hole ${fmt(fd.range, 1)} m` + (fo ? `, alcance horizontal ${fmt(fo.range, 0)} m` : "") + ". Ajuste preliminar, uma estrutura esférica."
      + (msgs.length ? " Pontos: " + msgs.join(", ") + "." : ""),
      msgs.includes("efeito pepita alto") ? "Pepita alta aumenta suavização e viés condicional; ancorar no variograma down-hole e revisar o protocolo de amostragem."
        : msgs.length ? "Espaçamento atual pode não suportar recurso Medido; avaliar adensamento." : "");
  }
  if (sp) add("Continuidade", "Espaçamento entre furos", OK,
    `Distância ao furo mais próximo: mediana ${fmt(sp.median, 0)} m (P10 ${fmt(sp.p10, 0)} m, P90 ${fmt(sp.p90, 0)} m), ${sp.n_holes} furos.`);
  return C;
}

function verdict(C) {
  const nc = C.filter((c) => c.status === CRITICO).length, na = C.filter((c) => c.status === ATENCAO).length;
  let status, text;
  if (nc) { status = "NÃO APTO"; text = (nc > 1 ? `${nc} itens críticos precisam ser corrigidos` : "1 item crítico precisa ser corrigido") + " no banco antes da estimativa."; }
  else if (na) { status = "APTO COM RESSALVAS"; text = "Sem item crítico. " + (na > 1 ? `${na} pontos de atenção devem ser tratados ou justificados` : "1 ponto de atenção deve ser tratado ou justificado") + " no relatório do CP."; }
  else { status = "APTO"; text = "O banco passou em todos os critérios configurados."; }
  return { status, text, n_crit: nc, n_warn: na, n_ok: C.length - nc - na };
}

function recommendations({ R, cfg, primary }) {
  const rec = [];
  const crit = R.checks.filter((c) => c.status === CRITICO && c.categoria === "Banco");
  if (crit.length) rec.push("Corrigir no banco de origem, antes de qualquer estimativa: " + crit.map((c) => `${c.item} (${c.detalhe.replace(/\.$/, "")})`).join("; ") + ".");
  if (R.composite) {
    const okc = R.composite.conservation.every((c) => !isNum(c.diff_pct) || Math.abs(c.diff_pct) <= cfg.metal_conservation_tol);
    rec.push(okc ? `Compositar em ${fmt(R.composite.length)} m pelo método best-fit, quebrando os compostos nos contatos de domínio. A média ponderada dos compostos reproduziu a das amostras dentro da tolerância.`
      : `Compositar em ${fmt(R.composite.length)} m (best-fit) e revisar a cobertura mínima, porque a média dos compostos não reproduziu a das amostras.`);
  }
  const caps = [];
  for (const [d, dd] of Object.entries(R.outliers)) for (const [v, o] of Object.entries(dd)) if (o && o.needs_cap) caps.push(`${v} em ${d} = ${fmt(o.suggestion.cap, 3)}`);
  if (caps.length) rec.push("Corte de teores altos como ponto de partida: " + caps.join("; ") + ". Antes de fechar, ver no mapa se os valores cortados estão agrupados; se estiverem, o caminho é subdomínio.");
  const dk = Object.entries(R.decluster);
  if (dk.length) rec.push(`Usar a média desagrupada de ${primary} como referência na validação do modelo (swath e comparação global): ` + dk.map(([d, r]) => `${d} ${fmt(r.declustered_mean)}`).join("; ") + ".");
  const cts = R.contacts[primary] || [];
  const hard = cts.filter((c) => c.kind === "abrupto").map((c) => c.pair.join("/"));
  const soft = cts.filter((c) => c.kind === "gradacional").map((c) => c.pair.join("/"));
  if (hard.length) rec.push("Contatos rígidos (sem compartilhar amostras): " + hard.join(", ") + ".");
  if (soft.length) rec.push("Contatos gradacionais, candidatos a contato flexível: " + soft.join(", ") + ".");
  for (const [d, fits] of Object.entries(R.vario_fit)) {
    const f = fits[primary];
    if (!f || !f.downhole || !f.omni) continue;
    const dirs = Object.entries(f.directional).filter(([, v]) => v);
    const major = dirs.length ? dirs.reduce((a, b) => (b[1].range > a[1].range ? b : a)) : null;
    const minor = dirs.length ? dirs.reduce((a, b) => (b[1].range < a[1].range ? b : a)) : null;
    let txt = `Variograma inicial de ${primary} em ${d}: pepita ${fmt(f.downhole.nugget, 3)} (${fmt(f.downhole.rel_nugget * 100, 0)}% do patamar no down-hole), alcance horizontal de ${fmt(f.omni.range, 0)} m e vertical de ${fmt(f.downhole.range, 1)} m`;
    if (major && minor && major[0] !== minor[0]) txt += `; maior alcance no azimute ${major[0].slice(2)}° (${fmt(major[1].range, 0)} m) e menor no ${minor[0].slice(2)}° (${fmt(minor[1].range, 0)} m)`;
    rec.push(txt + ". Refinar a modelagem no software de estimativa; o ajuste aqui tem uma estrutura só.");
  }
  const tr = R.checks.find((c) => c.item.startsWith("Tendência") && c.status !== OK);
  if (tr) rec.push(tr.detalhe + " " + tr.recomendacao);
  if (R.checks.find((c) => c.item === "Fechamento químico" && c.status !== OK)) rec.push("Investigar o fechamento químico por lote de laboratório e por litologia antes de usar SiO2 calculado por diferença.");
  return rec;
}
