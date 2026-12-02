// Compara o motor JS com a referência gerada pelo pacote Python.
// Uso: python geoeda/tests/dump_reference.py /tmp/reference.json && node geoeda/tests/engine.test.mjs /tmp/reference.json
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { detectColumns, runEDA, fmt, pyRound, toNum } from "../js/engine.js";

const here = dirname(fileURLToPath(import.meta.url));
const refPath = process.argv[2] || "/tmp/reference.json";
const ref = JSON.parse(readFileSync(refPath, "utf8"));
const csv = readFileSync(join(here, "../python/geoeda/data/exemplo_qf_sondagem.csv"), "utf8").trim().split(/\r?\n/);
const headers = csv[0].split(",");
const rows = csv.slice(1).map((l) => { const c = l.split(","); const o = {}; headers.forEach((h, i) => { o[h] = c[i]; }); return o; });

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

const map = detectColumns(headers, rows);
ok(map.hole === "HOLEID" && map.from === "FROM" && map.domain === "DOMINIO", "detecção de colunas");
ok(JSON.stringify(map.variables) === JSON.stringify(ref.mapping.variables), "variáveis detectadas");

const t0 = Date.now();
const { results: R } = runEDA(rows, map, {});
console.log(`runEDA: ${Date.now() - t0} ms`);

ok(R.duplicates.exact === ref.duplicates.exact, "duplicatas");
ok(R.duplicates.same_from === ref.duplicates.same_from, "mesmo furo e FROM");
for (const k of ["invalid", "overlaps", "gaps", "holes"]) ok(R.intervals[k] === ref.intervals[k], `intervals.${k}`);
close(R.intervals.gap_length, ref.intervals.gap_length, "gap_length");
R.ranges.forEach((r, i) => ok(r.n_out === ref.ranges[i].n_out, `ranges ${r.variable}`));
ok(R.closure.n_out === ref.closure.n_out && R.closure.n_valid === ref.closure.n_valid, "fechamento");
close(R.closure.mean_total, ref.closure.mean_total, "fechamento média");
R.sentinels.forEach((s, i) => { for (const k of ["sentinels", "below_ld", "other_negative"]) ok(s[k] === ref.sentinels[i][k], `sentinels ${s.variable}.${k}`); });
close(R.lengths.mode, ref.lengths.mode, "moda comprimento");
ok(R.composite.n === ref.composite.n, `compostos js=${R.composite.n} py=${ref.composite.n}`);
R.composite.conservation.forEach((c, i) => close(c.mean_comp_lw, ref.composite.conservation[i].mean_comp_lw, `conservação ${c.variable}`));
ok(JSON.stringify(R.domains) === JSON.stringify(ref.domains), "domínios");
close(R.spacing.median, ref.spacing.median, "espaçamento");

for (const kind of ["raw", "comp", "decl"]) for (const d of Object.keys(ref.stats[kind])) for (const v of ref.mapping.variables) {
  const a = R.stats[kind][d][v], b = ref.stats[kind][d][v];
  ok(a.n === b.n, `stats ${kind} ${d} ${v} n`);
  for (const k of ["mean", "std", "median", "q1", "q3", "p95", "skew"]) close(a[k], b[k], `stats ${kind} ${d} ${v} ${k}`, 1e-6, 1e-9);
}
for (const d of Object.keys(ref.decluster)) {
  close(R.decluster[d].best_size, ref.decluster[d].best_size, `decluster ${d} célula`);
  close(R.decluster[d].declustered_mean, ref.decluster[d].declustered_mean, `decluster ${d} média`);
  ok(R.decluster[d].mode === ref.decluster[d].mode, `decluster ${d} modo`);
}
for (const d of Object.keys(ref.outliers)) for (const v of Object.keys(ref.outliers[d])) {
  const a = R.outliers[d][v], b = ref.outliers[d][v];
  if (!b) { ok(!a, `outliers ${d} ${v} nulo`); continue; }
  ok(a.needs_cap === b.needs_cap, `outliers ${d} ${v} needs_cap`);
  if (b.suggestion) close(a.suggestion.cap, b.suggestion.cap, `corte ${d} ${v}`);
  a.deciles.forEach((x, i) => close(x.metal_pct, b.deciles[i].metal_pct, `decil ${d} ${v} ${i}`));
}
for (const d of Object.keys(ref.swath)) for (const ax of ["X", "Y", "Z"]) {
  const a = R.swath[d][ref.mapping.primary][ax], b = ref.swath[d][ref.mapping.primary][ax];
  ok(JSON.stringify(a.count) === JSON.stringify(b.count), `swath ${d} ${ax} contagem`);
  if (b.trend) close(a.trend.r2, b.trend.r2, `swath ${d} ${ax} r2`);
}
const cj = R.contacts[ref.mapping.primary], cp = ref.contacts[ref.mapping.primary];
ok(cj.length === cp.length, "contatos: quantidade");
cj.forEach((c, i) => { ok(c.n === cp[i].n && c.kind === cp[i].kind, `contato ${c.pair}`); close(c.jump, cp[i].jump, `contato ${c.pair} salto`); });
for (const d of Object.keys(ref.vario)) for (const s of ["DH", "OMNI", "AZ0", "AZ45", "AZ90", "AZ135"]) for (const v of ref.mapping.variables) {
  const a = R.vario[d][s][v], b = ref.vario[d][s][v];
  ok(JSON.stringify(a.npairs) === JSON.stringify(b.npairs), `vario ${d} ${s} ${v} pares`);
  a.gamma.forEach((g, i) => close(g, b.gamma[i], `vario ${d} ${s} ${v} gamma[${i}]`, 1e-6));
}
for (const d of Object.keys(ref.vario_fit)) for (const v of ref.mapping.variables) {
  const a = R.vario_fit[d][v], b = ref.vario_fit[d][v];
  if (b.downhole) { close(a.downhole.range, b.downhole.range, `ajuste DH ${d} ${v}`, 1e-6); close(a.downhole.nugget, b.downhole.nugget, `pepita ${d} ${v}`, 1e-5, 1e-7); }
  if (b.omni) close(a.omni.range, b.omni.range, `ajuste OMNI ${d} ${v}`, 1e-6);
}
ok(R.checks.length === ref.checks.length, `checklist: ${R.checks.length} x ${ref.checks.length}`);
R.checks.forEach((c, i) => {
  const b = ref.checks[i] || {};
  ok(c.item === b.item && c.status === b.status, `check ${i}: ${c.item}/${c.status} x ${b.item}/${b.status}`);
  ok(c.detalhe === b.detalhe, `check ${i} detalhe:\n  js: ${c.detalhe}\n  py: ${b.detalhe}`);
});
ok(R.verdict.status === ref.verdict.status && R.verdict.text === ref.verdict.text, "parecer");

console.log(`${checks - fails}/${checks} verificações passaram`);
if (fails) process.exit(1);
