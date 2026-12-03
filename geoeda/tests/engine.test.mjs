// Compara o motor JS com a referência gerada pelo pacote Python.
// Uso: python geoeda/tests/dump_reference.py /tmp/reference.json && node geoeda/tests/engine.test.mjs /tmp/reference.json
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { detectColumns, runEDA, runFromTables, fmt, pyRound, toNum, HolePath } from "../js/engine.js";

const here = dirname(fileURLToPath(import.meta.url));
const refPath = process.argv[2] || "/tmp/reference.json";
const REF = JSON.parse(readFileSync(refPath, "utf8"));
const readCSV = (f) => {
  const csv = readFileSync(join(here, "../python/geoeda/data", f), "utf8").trim().split(/\r?\n/);
  const hd = csv[0].split(",");
  return { headers: hd, rows: csv.slice(1).map((l) => { const c = l.split(","); const o = {}; hd.forEach((h, i) => { o[h] = c[i]; }); return o; }) };
};
const { headers, rows } = readCSV("exemplo_qf_sondagem.csv");

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.error("FALHA:", msg); } };
const close = (a, b, msg, rel = 1e-7, abs = 1e-9) => {
  if ((a === null || Number.isNaN(a)) && (b === null || b === undefined)) { checks++; return; }
  ok(typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= abs + rel * Math.abs(b), `${msg}: js=${a} py=${b}`);
};

// utilitários
ok(pyRound(2.5) === 2 && pyRound(3.5) === 4 && pyRound(-2.5) === -2, "pyRound meio para o par");
ok(fmt(1234.567, 2) === "1.234,57" && fmt(-0.5, 1) === "-0,5", "fmt brasileiro");
ok(toNum("64,5") === 64.5 && Number.isNaN(toNum("abc")), "toNum vírgula decimal");

function compare(R, ref, tag) {
  const ok2 = ok;
  const okT = (c, msg) => ok2(c, `[${tag}] ${msg}`);
  const closeT = (a, b, msg, rel, abs) => close(a, b, `[${tag}] ${msg}`, rel, abs);
  {

okT(R.duplicates.exact === ref.duplicates.exact, "duplicatas");
okT(R.duplicates.same_from === ref.duplicates.same_from, "mesmo furo e FROM");
for (const k of ["invalid", "overlaps", "gaps", "holes"]) okT(R.intervals[k] === ref.intervals[k], `intervals.${k}`);
closeT(R.intervals.gap_length, ref.intervals.gap_length, "gap_length");
R.ranges.forEach((r, i) => okT(r.n_out === ref.ranges[i].n_out, `ranges ${r.variable}`));
okT(R.closure.n_out === ref.closure.n_out && R.closure.n_valid === ref.closure.n_valid, "fechamento");
closeT(R.closure.mean_total, ref.closure.mean_total, "fechamento média");
R.sentinels.forEach((s, i) => { for (const k of ["sentinels", "below_ld", "other_negative"]) okT(s[k] === ref.sentinels[i][k], `sentinels ${s.variable}.${k}`); });
closeT(R.lengths.mode, ref.lengths.mode, "moda comprimento");
okT(R.composite.n === ref.composite.n, `compostos js=${R.composite.n} py=${ref.composite.n}`);
R.composite.conservation.forEach((c, i) => closeT(c.mean_comp_lw, ref.composite.conservation[i].mean_comp_lw, `conservação ${c.variable}`));
okT(JSON.stringify(R.domains) === JSON.stringify(ref.domains), "domínios");
closeT(R.spacing.median, ref.spacing.median, "espaçamento");

for (const kind of ["raw", "comp", "decl"]) for (const d of Object.keys(ref.stats[kind])) for (const v of ref.mapping.variables) {
  const a = R.stats[kind][d][v], b = ref.stats[kind][d][v];
  okT(a.n === b.n, `stats ${kind} ${d} ${v} n`);
  for (const k of ["mean", "std", "median", "q1", "q3", "p95", "skew"]) closeT(a[k], b[k], `stats ${kind} ${d} ${v} ${k}`, 1e-6, 1e-9);
}
for (const d of Object.keys(ref.decluster)) {
  closeT(R.decluster[d].best_size, ref.decluster[d].best_size, `decluster ${d} célula`);
  closeT(R.decluster[d].declustered_mean, ref.decluster[d].declustered_mean, `decluster ${d} média`);
  okT(R.decluster[d].mode === ref.decluster[d].mode, `decluster ${d} modo`);
}
for (const d of Object.keys(ref.outliers)) for (const v of Object.keys(ref.outliers[d])) {
  const a = R.outliers[d][v], b = ref.outliers[d][v];
  if (!b) { okT(!a, `outliers ${d} ${v} nulo`); continue; }
  okT(a.needs_cap === b.needs_cap, `outliers ${d} ${v} needs_cap`);
  if (b.suggestion) closeT(a.suggestion.cap, b.suggestion.cap, `corte ${d} ${v}`);
  a.deciles.forEach((x, i) => closeT(x.metal_pct, b.deciles[i].metal_pct, `decil ${d} ${v} ${i}`));
}
for (const d of Object.keys(ref.swath)) for (const ax of ["X", "Y", "Z"]) {
  const a = R.swath[d][ref.mapping.primary][ax], b = ref.swath[d][ref.mapping.primary][ax];
  okT(JSON.stringify(a.count) === JSON.stringify(b.count), `swath ${d} ${ax} contagem`);
  if (b.trend) closeT(a.trend.r2, b.trend.r2, `swath ${d} ${ax} r2`);
}
const cj = R.contacts[ref.mapping.primary], cp = ref.contacts[ref.mapping.primary];
okT(cj.length === cp.length, "contatos: quantidade");
cj.forEach((c, i) => { okT(c.n === cp[i].n && c.kind === cp[i].kind, `contato ${c.pair}`); closeT(c.jump, cp[i].jump, `contato ${c.pair} salto`); });
for (const d of Object.keys(ref.vario)) for (const s of ["DH", "OMNI", "AZ0", "AZ45", "AZ90", "AZ135"]) for (const v of ref.mapping.variables) {
  const a = R.vario[d][s][v], b = ref.vario[d][s][v];
  okT(JSON.stringify(a.npairs) === JSON.stringify(b.npairs), `vario ${d} ${s} ${v} pares`);
  a.gamma.forEach((g, i) => closeT(g, b.gamma[i], `vario ${d} ${s} ${v} gamma[${i}]`, 1e-6));
}
for (const d of Object.keys(ref.vario_fit)) for (const v of ref.mapping.variables) {
  const a = R.vario_fit[d][v], b = ref.vario_fit[d][v];
  if (b.downhole) { closeT(a.downhole.range, b.downhole.range, `ajuste DH ${d} ${v}`, 1e-6); closeT(a.downhole.nugget, b.downhole.nugget, `pepita ${d} ${v}`, 1e-5, 1e-7); }
  if (b.omni) closeT(a.omni.range, b.omni.range, `ajuste OMNI ${d} ${v}`, 1e-6);
}
okT(R.checks.length === ref.checks.length, `checklist: ${R.checks.length} x ${ref.checks.length}`);
R.checks.forEach((c, i) => {
  const b = ref.checks[i] || {};
  okT(c.item === b.item && c.status === b.status, `check ${i}: ${c.item}/${c.status} x ${b.item}/${b.status}`);
  okT(c.detalhe === b.detalhe, `check ${i} detalhe:\n  js: ${c.detalhe}\n  py: ${b.detalhe}`);
});
okT(R.verdict.status === ref.verdict.status && R.verdict.text === ref.verdict.text, "parecer");

  }
}

const map = detectColumns(headers, rows);
ok(map.hole === "HOLEID" && map.from === "FROM" && map.domain === "DOMINIO", "detecção de colunas");
ok(JSON.stringify(map.variables) === JSON.stringify(REF.single.mapping.variables), "variáveis detectadas");
let t0 = Date.now();
const single = runEDA(rows, map, {}).results;
console.log(`tabela única: ${Date.now() - t0} ms`);
compare(single, REF.single, "tabela única");

// quatro tabelas
const T = {};
for (const [k, f] of [["collar", "exemplo_collar.csv"], ["survey", "exemplo_survey.csv"], ["litho", "exemplo_litologia.csv"], ["assay", "exemplo_assay.csv"]]) T[k] = readCSV(f).rows;
t0 = Date.now();
const tab = runFromTables(T, {}, REF.domain_map, {}, {}).results;
console.log(`quatro tabelas: ${Date.now() - t0} ms`);
ok(JSON.stringify(tab.variables) === JSON.stringify(REF.tables.mapping.variables), "[4 tabelas] variáveis");
const dj = tab.drillhole, dp = REF.tables.drillhole;
for (const k of ["n_collar", "n_survey", "n_litho", "survey_bad", "n_orphan_assay_rows", "assay_beyond_eoh", "assay_no_litho", "assay_crossing", "twin_collars", "n_holes_used"]) ok(dj[k] === dp[k], `[4 tabelas] drillhole.${k}: ${dj[k]} x ${dp[k]}`);
for (const k of ["orphan_assay", "orphan_litho", "no_survey", "survey_beyond_eoh", "dup_collar"]) ok(JSON.stringify(dj[k]) === JSON.stringify(dp[k]), `[4 tabelas] drillhole.${k}`);
ok(JSON.stringify(dj.litho_qc) === JSON.stringify(dp.litho_qc) || Math.abs(dj.litho_qc.gap_length - dp.litho_qc.gap_length) < 1e-9, "[4 tabelas] litho_qc");
ok(dj.doglegs.length === dp.doglegs.length, "[4 tabelas] doglegs");
dj.doglegs.forEach((d, i) => close(d.severity, dp.doglegs[i].severity, "[4 tabelas] dogleg"));
for (const h of Object.keys(dp.traces)) for (let q = 0; q < 2; q++) for (let k = 0; k < 3; k++) close(dj.traces[h][q][k], dp.traces[h][q][k], `[4 tabelas] traço ${h}`, 1e-9, 1e-6);
ok(tab.n_excluded_domain === REF.tables.n_excluded_domain, "[4 tabelas] excluídos");
compare(tab, REF.tables, "4 tabelas");

// geometria
const arc = new HolePath([0, 0, 0], [0, 100], [90, 90], [-90, 0]);
const Rr = 100 / (Math.PI / 2);
close(arc.P[1][0], Rr, "arco x"); close(arc.P[1][2], -Rr, "arco z");
console.log(`${checks - fails}/${checks} verificações passaram`);
if (fails) process.exit(1);
