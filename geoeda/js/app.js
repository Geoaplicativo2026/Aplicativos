// Interface do GeoEDA no navegador.
import { detectColumns, detectTableColumns, guessSheet, DEFAULTS, fmt, OK, ATENCAO, CRITICO } from "./engine.js";
import * as C from "./charts.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const plu = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const PCONF = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"], toImageButtonOptions: { format: "png", scale: 2 } };
const STATUS_CLS = { [OK]: "ok", [ATENCAO]: "warn", [CRITICO]: "crit" };
const VERDICT_CLS = { "APTO": "ok", "APTO COM RESSALVAS": "warn", "NÃO APTO": "crit" };

const S = { mode: "tables", tables: {}, domainPreset: null, rows: null, headers: [], fileName: "", workbook: null, out: null, colors: {}, rendered: new Set(), lastJob: null, lastCfg: null };

function toast(msg, ms = 2600) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms);
}

function plot(el, fig) {
  if (!window.Plotly) { el.innerHTML = '<p class="muted small" style="padding:12px">Plotly não carregou (sem internet?).</p>'; return; }
  window.Plotly.react(el, fig.data, fig.layout, PCONF);
}

function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

// --------------------------------------------------------------------- leitura
const SLOTS = [
  ["collar", "Collar", true, "Furo, X, Y, Z, profundidade final, azimute e mergulho"],
  ["survey", "Survey", false, "Furo, profundidade, azimute e mergulho. Sem ela, vale o azimute e o mergulho do collar"],
  ["litho", "Litologia", false, "Furo, de, até e código. Define os domínios"],
  ["assay", "Assay", true, "Furo, de, até e teores"],
];
const SAMPLE_FILES = { collar: "exemplo_collar.csv", survey: "exemplo_survey.csv", litho: "exemplo_litologia.csv", assay: "exemplo_assay.csv" };
const SAMPLE_DOMAIN_MAP = { CG: "CANGA", HF: "HEMATITA", IF: "ITABIRITO", IC: "ITABIRITO", FL: "ESTERIL" };

function parseCSVText(text) {
  const res = window.Papa.parse(text, { header: true, skipEmptyLines: "greedy", dynamicTyping: false,
    delimitersToGuess: [",", ";", "\t", "|"], transformHeader: (h) => h.trim() });
  if (!res.data.length) throw new Error("Arquivo vazio ou sem cabeçalho.");
  return { rows: res.data, headers: res.meta.fields.filter((h) => h !== "") };
}

function sheetRows(wb, name) {
  const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: "", raw: true });
  const fixed = rows.map((r) => { const o = {}; for (const [k, v] of Object.entries(r)) o[String(k).trim()] = v; return o; });
  return { rows: fixed, headers: fixed.length ? Object.keys(fixed[0]) : [] };
}

async function readAny(file) {
  if (/\.(xlsx|xlsm|xls)$/i.test(file.name)) {
    if (!window.XLSX) throw new Error("Biblioteca de Excel não carregou. Salve como CSV ou verifique a internet.");
    return { workbook: window.XLSX.read(await file.arrayBuffer(), { type: "array" }) };
  }
  let text = await file.text();
  if (text.includes("�")) text = new TextDecoder("latin1").decode(await file.arrayBuffer());
  return parseCSVText(text);
}

function setMode(mode) {
  S.mode = mode;
  $$("#mode button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("#mode-tables").classList.toggle("hidden", mode !== "tables");
  $("#mode-single").classList.toggle("hidden", mode !== "single");
  $("#preview").classList.add("hidden");
  $("#file-info").textContent = "";
  $("#card-map").classList.add("hidden");
  if (mode === "tables" && S.tables.collar && S.tables.assay) buildMapping();
  if (mode === "single" && S.rows) buildMapping();
}

// ---- quatro tabelas
async function loadSlot(slot, file) {
  const info = $(`[data-slot="${slot}"] .slot-info`);
  info.textContent = "Lendo...";
  try {
    const r = await readAny(file);
    if (r.workbook) {
      const names = r.workbook.SheetNames;
      const guessed = {};
      for (const n of names) { const t = guessSheet(n); if (t && !guessed[t]) guessed[t] = n; }
      if (Object.keys(guessed).length >= 2) {
        for (const [t, n] of Object.entries(guessed)) setTable(t, { ...sheetRows(r.workbook, n), name: `${file.name} · ${n}` });
        toast(`Abas reconhecidas: ${Object.entries(guessed).map(([t, n]) => `${n} → ${SLOTS.find((s) => s[0] === t)[1]}`).join(", ")}`, 5000);
      } else setTable(slot, { ...sheetRows(r.workbook, guessed[slot] || names[0]), name: `${file.name} · ${guessed[slot] || names[0]}` });
    } else setTable(slot, { ...r, name: file.name });
  } catch (e) { info.textContent = "Erro: " + e.message; }
  afterTables();
}

function setTable(slot, t) {
  S.tables[slot] = t;
  const el = $(`[data-slot="${slot}"]`);
  el.classList.add("loaded");
  $(".slot-info", el).textContent = `${t.name}: ${t.rows.length.toLocaleString("pt-BR")} linhas`;
}

function afterTables() {
  const T = S.tables;
  const miss = SLOTS.filter(([k, , req]) => req && !T[k]).map(([, lab]) => lab);
  $("#file-info").textContent = miss.length ? `Falta carregar: ${miss.join(" e ")}.` : "";
  if (T.assay) S.fileName = T.assay.name;
  if (T.assay) showPreview(T.assay.rows, T.assay.headers);
  if (!miss.length) { buildMapping(); $("#card-map").classList.remove("hidden"); $("#card-map").scrollIntoView({ behavior: "smooth", block: "start" }); }
}

async function loadSample4() {
  $("#file-info").textContent = "Carregando banco de exemplo...";
  try {
    for (const [k, f] of Object.entries(SAMPLE_FILES)) {
      const r = await fetch("python/geoeda/data/" + f);
      if (!r.ok) throw new Error("não encontrei " + f);
      setTable(k, { ...parseCSVText(await r.text()), name: f });
    }
    S.domainPreset = { ...SAMPLE_DOMAIN_MAP };
    S.fileName = "exemplo (4 tabelas)";
    afterTables();
  } catch (e) { $("#file-info").textContent = "Erro: " + e.message; }
}

// ---- tabela única
function readSheet(name) {
  const r = sheetRows(S.workbook, name);
  setData(r.rows, r.headers, `${S.fileName} · planilha ${name}`);
}

async function loadFile(file) {
  S.fileName = file.name;
  $("#file-info").textContent = `Lendo ${file.name}...`;
  try {
    const r = await readAny(file);
    if (r.workbook) {
      S.workbook = r.workbook;
      const names = r.workbook.SheetNames;
      $("#sheet").innerHTML = names.map((n) => `<option>${esc(n)}</option>`).join("");
      $("#sheet-pick").classList.toggle("hidden", names.length < 2);
      readSheet(names[0]);
    } else { $("#sheet-pick").classList.add("hidden"); setData(r.rows, r.headers, file.name); }
  } catch (e) { $("#file-info").textContent = "Erro: " + e.message; }
}

async function loadSample() {
  $("#file-info").textContent = "Carregando banco de exemplo...";
  try {
    const r = await fetch("python/geoeda/data/exemplo_qf_sondagem.csv");
    if (!r.ok) throw new Error("não encontrei o arquivo de exemplo");
    const { rows, headers } = parseCSVText(await r.text());
    S.fileName = "exemplo_qf_sondagem.csv";
    $("#sheet-pick").classList.add("hidden");
    setData(rows, headers, "Banco de exemplo (QF sintético)");
  } catch (e) { $("#file-info").textContent = "Erro: " + e.message; }
}

function showPreview(rows, headers) {
  const pv = $("#preview");
  pv.innerHTML = "<table><tr>" + headers.map((h) => `<th>${esc(h)}</th>`).join("") + "</tr>" +
    rows.slice(0, 6).map((r) => "<tr>" + headers.map((h) => `<td>${esc(r[h])}</td>`).join("") + "</tr>").join("") + "</table>";
  pv.classList.remove("hidden");
}

function setData(rows, headers, label) {
  S.rows = rows; S.headers = headers;
  $("#file-info").textContent = `${label}: ${rows.length.toLocaleString("pt-BR")} linhas, ${headers.length} colunas.`;
  showPreview(rows, headers);
  buildMapping();
  $("#card-map").classList.remove("hidden");
  $("#card-map").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ------------------------------------------------------------------ mapeamento
const ROLES = [["hole", "Furo"], ["x", "X"], ["y", "Y"], ["z", "Z"], ["from", "De (FROM)"], ["to", "Até (TO)"], ["domain", "Domínio"]];
const TROLES = {
  collar: [["hole", "Furo"], ["x", "X"], ["y", "Y"], ["z", "Z"], ["depth", "Profundidade final"], ["azimuth", "Azimute"], ["dip", "Mergulho"]],
  survey: [["hole", "Furo"], ["depth", "Profundidade"], ["azimuth", "Azimute"], ["dip", "Mergulho"]],
  litho: [["hole", "Furo"], ["from", "De"], ["to", "Até"], ["litho", "Código de litologia"]],
  assay: [["hole", "Furo"], ["from", "De"], ["to", "Até"]],
};

const optsFor = (headers, sel) => `<option value="">(nenhuma)</option>` + headers.map((h) => `<option ${h === sel ? "selected" : ""}>${esc(h)}</option>`).join("");

function buildMapping() {
  if (S.mode === "tables") return buildMappingTables();
  const auto = detectColumns(S.headers, S.rows);
  const domDefault = auto.domain || auto.litho || "";
  $("#map-grid").innerHTML = `<div class="grid-map">` + ROLES.map(([k, lab]) => `<label class="f">${lab}<select data-role="${k}">${optsFor(S.headers, k === "domain" ? domDefault : auto[k])}</select></label>`).join("")
    + `<label class="f">Variável principal<select id="primary"></select></label></div>`;
  $("#dommap-wrap").classList.add("hidden");
  const mapped = new Set(ROLES.map(([k]) => (k === "domain" ? domDefault : auto[k])).filter(Boolean));
  const candidates = detectColumns(S.headers.filter((h) => !mapped.has(h)), S.rows);
  buildChips(S.headers.filter((h) => !mapped.has(h) && isNumericCol(S.rows, h)), new Set(candidates.variables));
  buildAdvanced();
}

function buildMappingTables() {
  const T = S.tables;
  let h = "";
  for (const [k, lab] of SLOTS) {
    if (!T[k]) continue;
    const auto = detectTableColumns(T[k].headers, k);
    h += `<fieldset class="tgroup"><legend>${lab}</legend><div class="grid-map">` +
      TROLES[k].map(([role, rl]) => `<label class="f">${rl}<select data-trole="${k}.${role}">${optsFor(T[k].headers, auto[role])}</select></label>`).join("") + "</div></fieldset>";
  }
  h += `<div class="grid-map" style="margin-top:8px"><label class="f">Variável principal<select id="primary"></select></label></div>`;
  $("#map-grid").innerHTML = h;
  const ac = readTableCols().assay;
  const used = new Set([ac.hole, ac.from, ac.to]);
  const cand = T.assay.headers.filter((x) => !used.has(x) && isNumericCol(T.assay.rows, x));
  const known = detectColumns(T.assay.headers.filter((x) => !used.has(x)), T.assay.rows).variables;
  buildChips(cand, new Set(known.length ? known : cand));
  $$("[data-trole]").forEach((s) => s.addEventListener("change", () => { if (s.dataset.trole.startsWith("litho.")) buildDomainMap(); }));
  buildDomainMap();
  buildAdvanced();
}

function readTableCols() {
  const cols = { collar: {}, survey: {}, litho: {}, assay: {} };
  $$("[data-trole]").forEach((s) => { const [t, r] = s.dataset.trole.split("."); if (s.value) cols[t][r] = s.value; });
  return cols;
}

function buildDomainMap() {
  const wrap = $("#dommap-wrap");
  const T = S.tables, lc = readTableCols().litho;
  if (!T.litho || !lc.litho) { wrap.classList.add("hidden"); return; }
  const counts = new Map();
  for (const r of T.litho.rows) { const v = r[lc.litho]; const k = v === "" || v === null || v === undefined ? "SEM_LITO" : String(v).trim(); counts.set(k, (counts.get(k) || 0) + 1); }
  const preset = S.domainPreset || {};
  const codes = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  $("#dommap").innerHTML = `<table><thead><tr><th>Litologia</th><th>Intervalos</th><th>Domínio</th></tr></thead><tbody>` +
    codes.map(([k, n]) => `<tr><td>${esc(k)}</td><td class="num">${n}</td><td><input type="text" data-dom="${esc(k)}" value="${esc(preset[k] ?? (k === "SEM_LITO" ? "-" : k))}" style="width:100%;min-width:120px"></td></tr>`).join("") + "</tbody></table>";
  wrap.classList.remove("hidden");
}

function readDomainMap() {
  const m = {};
  $$("[data-dom]").forEach((i) => { const v = i.value.trim(); m[i.dataset.dom] = v || i.dataset.dom; });
  return m;
}

function buildChips(cands, sel) {
  $("#var-chips").innerHTML = cands.map((h) => `<label class="chip ${sel.has(h) ? "on" : ""}"><input type="checkbox" value="${esc(h)}" ${sel.has(h) ? "checked" : ""}>${esc(h)}</label>`).join("")
    || '<span class="muted small">Nenhuma coluna numérica encontrada.</span>';
  $$("#var-chips input").forEach((i) => i.addEventListener("change", () => { i.parentElement.classList.toggle("on", i.checked); refreshPrimary(); }));
  refreshPrimary();
}

function isNumericCol(rows, h) {
  let f = 0, g = 0;
  for (const r of rows.slice(0, 1500)) {
    const v = r[h]; if (v === "" || v === null || v === undefined) continue;
    f++; const s = typeof v === "number" ? v : Number(String(v).trim().replace(/^</, "").replace(/^(-?\d+),(\d+)$/, "$1.$2"));
    if (Number.isFinite(s)) g++;
  }
  return f > 0 && g / f > 0.9;
}

function selectedVars() { return $$("#var-chips input:checked").map((i) => i.value); }

function refreshPrimary() {
  const vars = selectedVars();
  const cur = $("#primary").value;
  const fe = vars.find((v) => v.toUpperCase() === "FE");
  const pick = vars.includes(cur) ? cur : fe || vars[0] || "";
  $("#primary").innerHTML = vars.map((v) => `<option ${v === pick ? "selected" : ""}>${esc(v)}</option>`).join("");
}

const ADV = [
  ["composite_length", "Comprimento do composto (m)", "number", "auto"],
  ["closure_min", "Fechamento mínimo (%)", "number", 98],
  ["closure_max", "Fechamento máximo (%)", "number", 102],
  ["vario_lag", "Lag horizontal (m)", "number", "auto"],
  ["vario_nlags", "Número de lags", "number", 12],
  ["vario_ang_tol", "Tolerância angular (°)", "number", 22.5],
  ["vario_dip_tol", "Mergulho máx. pares horiz. (°)", "number", 10],
  ["vario_bandwidth", "Largura de banda (m)", "number", "auto"],
  ["vario_azimuths", "Azimutes (°)", "text", "0, 45, 90, 135"],
  ["vario_max_pairs_samples", "Máx. compostos na variografia", "number", 6000],
  ["sentinels", "Códigos de sem dado", "text", DEFAULTS.sentinels.join("; ")],
  ["cv_warn", "CV de atenção", "number", 1],
  ["cv_crit", "CV crítico", "number", 2],
  ["missing_warn", "% ausente de atenção", "number", 5],
  ["min_samples_domain", "Mín. compostos por domínio", "number", 30],
  ["cluster_warn", "Desagrupamento: % de atenção", "number", 2],
  ["dogleg_warn", "Dogleg de atenção (°/30 m)", "number", 5, "tables"],
];

function buildAdvanced() {
  $("#adv-grid").innerHTML = ADV.filter((a) => !a[4] || a[4] === S.mode).map(([k, lab, t, ph]) => `<label class="f">${lab}<input type="${t}" step="any" data-adv="${k}" placeholder="${esc(ph)}" value="${typeof ph === "number" ? ph : (k === "sentinels" ? esc(ph) : "")}"></label>`).join("");
}

function readConfig() {
  const cfg = {};
  for (const el of $$("[data-adv]")) {
    const k = el.dataset.adv, raw = el.value.trim();
    if (raw === "") continue;
    if (k === "vario_azimuths") { const a = raw.split(/[;,\s]+/).map(Number).filter(Number.isFinite); if (a.length) cfg[k] = a; continue; }
    if (k === "sentinels") { const a = raw.split(/[;\s]+/).map((s) => Number(s.replace(",", "."))).filter(Number.isFinite); if (a.length) cfg[k] = a; continue; }
    const n = Number(raw.replace(",", "."));
    if (!Number.isFinite(n)) continue;
    if (k === "closure_min" || k === "closure_max") continue;
    if (k === "dogleg_warn") { cfg.drillhole = { dogleg_warn: n }; continue; }
    cfg[k] = k === "vario_nlags" || k === "vario_max_pairs_samples" || k === "min_samples_domain" ? Math.round(n) : n;
  }
  const lo = Number($('[data-adv="closure_min"]').value.replace(",", ".")), hi = Number($('[data-adv="closure_max"]').value.replace(",", "."));
  if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) cfg.closure_range = [lo, hi];
  return cfg;
}

function readMapping() {
  const m = {};
  $$("[data-role]").forEach((s) => { m[s.dataset.role] = s.value || null; });
  m.variables = selectedVars();
  m.primary = $("#primary").value;
  return m;
}

// ----------------------------------------------------------------------- rodar
function run(jobOverride = null, cfgOverride = null, after = null) {
  const cfg = cfgOverride || readConfig();
  let job = jobOverride;
  if (!job) {
    if (S.mode === "tables") {
      const cols = readTableCols();
      for (const r of ["hole", "x", "y", "z"]) if (!cols.collar[r]) { toast("Mapeie furo, X, Y e Z do collar."); return; }
      for (const r of ["hole", "from", "to"]) if (!cols.assay[r]) { toast("Mapeie furo, de e até do assay."); return; }
      job = { mode: "tables", tables: Object.fromEntries(Object.entries(S.tables).map(([k, t]) => [k, t.rows])), cols, domainMap: readDomainMap(),
        mapping: { variables: selectedVars(), primary: $("#primary").value } };
    } else {
      const m = readMapping();
      if (!m.x || !m.y || !m.z) { toast("Mapeie as colunas X, Y e Z."); return; }
      job = { mode: "single", rows: S.rows, mapping: m };
    }
  }
  if (!job.mapping.variables.length) { toast("Escolha pelo menos uma variável."); return; }
  S.lastJob = job; S.lastCfg = cfg;
  const btn = $("#btn-run"); btn.disabled = true;
  const bar = $("#progress"); bar.style.display = "block";
  const setP = (msg, pct) => { $("#progress div").style.width = pct + "%"; $("#progress-msg").textContent = msg; };
  setP("Preparando", 2);
  const t0 = performance.now();
  const done = (out) => {
    btn.disabled = false; bar.style.display = "none"; $("#progress-msg").textContent = "";
    $("#run-time").textContent = `Análise concluída em ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
    showResults(out);
    if (after) after();
  };
  const fail = (msg) => { btn.disabled = false; bar.style.display = "none"; $("#progress-msg").textContent = "Erro: " + msg; console.error(msg); };
  try {
    const w = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      const d = e.data;
      if (d.type === "progress") setP(d.msg, d.pct);
      else if (d.type === "done") { w.terminate(); done(d.out); }
      else if (d.type === "error") { w.terminate(); fail(d.message); }
    };
    w.onerror = (e) => { e.preventDefault(); w.terminate(); runMain(job, cfg, setP).then(done, (er) => fail(er.message)); };
    w.postMessage({ job, cfg });
  } catch (e) {
    runMain(job, cfg, setP).then(done, (er) => fail(er.message));
  }
}

async function runMain(job, cfg, setP) {
  const E = await import("./engine.js");
  await new Promise((r) => setTimeout(r, 30));
  return job.mode === "tables" ? E.runFromTables(job.tables, job.cols, job.domainMap, job.mapping, cfg, setP) : E.runEDA(job.rows, job.mapping, cfg, setP);
}

// ------------------------------------------------------------------- resultados
const TABS = [
  ["parecer", "Parecer", null],
  ["banco", "Furos e banco", ["Furos", "Banco"]],
  ["estat", "Estatística", ["Distribuição"]],
  ["extremos", "Extremos", null],
  ["corr", "Correlações", null],
  ["espacial", "Espacial", null],
  ["declus", "Desagrupamento", ["Agrupamento"]],
  ["swath", "Swath", ["Estacionaridade"]],
  ["contatos", "Contatos e domínios", ["Domínios", "Suporte"]],
  ["vario", "Variografia", ["Continuidade"]],
];

function showResults(out) {
  S.out = out; S.rendered = new Set();
  const R = out.results;
  S.colors = C.domColors(R.domains);
  const v = R.verdict;
  $("#verdict").className = "verdict " + VERDICT_CLS[v.status];
  $("#verdict").innerHTML = `<div class="v-status">${esc(v.status)}</div><div class="v-text">${esc(v.text)}<div class="muted small" style="margin-top:4px">Variável principal ${esc(R.primary)} · ${esc(S.fileName)}</div></div>`;
  const k = [
    [R.n_rows.toLocaleString("pt-BR"), "amostras"], [R.n_holes ?? "-", "furos"],
    [R.composite ? R.composite.n.toLocaleString("pt-BR") : "-", R.composite ? `compostos de ${fmt(R.composite.length)} m` : "compostos"],
    [R.domains.length, "domínios"], [v.n_ok, "itens OK", "ok"], [v.n_warn, "de atenção", "warn"], [v.n_crit, "críticos", "crit"],
  ];
  $("#kpis").innerHTML = k.map(([a, b, c]) => `<div class="kpi ${c || ""}"><b>${a}</b><span>${esc(b)}</span></div>`).join("");
  const worst = (cats) => {
    if (!cats) return null;
    const st = R.checks.filter((c) => cats.includes(c.categoria)).map((c) => c.status);
    return st.includes(CRITICO) ? "crit" : st.includes(ATENCAO) ? "warn" : null;
  };
  const extremosFlag = R.checks.some((c) => c.item.startsWith("Valores extremos") && c.status !== OK) ? "warn" : null;
  $("#tabs").innerHTML = TABS.map(([id, lab, cats]) => {
    const w = id === "extremos" ? extremosFlag : worst(cats);
    return `<button data-tab="${id}">${lab}${w ? `<span class="dot ${w}"></span>` : ""}</button>`;
  }).join("");
  $("#panes").innerHTML = TABS.map(([id]) => `<div class="pane" id="pane-${id}"></div>`).join("");
  $$("#tabs button").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab)));
  $("#results").classList.remove("hidden");
  openTab("parecer");
  $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
}

function openTab(id) {
  $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === id));
  $$(".pane").forEach((p) => p.classList.toggle("on", p.id === "pane-" + id));
  if (!S.rendered.has(id)) { S.rendered.add(id); RENDER[id]($("#pane-" + id)); }
  else $$(".js-plotly-plot", $("#pane-" + id)).forEach((el) => window.Plotly && window.Plotly.Plots.resize(el));
}

function table(header, rows, numCols = []) {
  const nc = new Set(numCols);
  return `<div class="tbl-wrap"><table><thead><tr>${header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
    rows.map((r) => "<tr>" + r.map((c, j) => (c && c.__html ? `<td>${c.__html}</td>` : `<td class="${nc.has(j) ? "num" : ""}">${esc(c)}</td>`)).join("") + "</tr>").join("") +
    "</tbody></table></div>";
}
const badge = (s) => ({ __html: `<span class="badge ${STATUS_CLS[s]}">${esc(s)}</span>` });
const selHTML = (id, label, opts, val) => `<label class="f">${label}<select id="${id}">${opts.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(t)}</option>`; }).join("")}</select></label>`;
const chartDiv = (id, cls = "") => `<div class="chart ${cls}" id="${id}"></div>`;

const STATS_HDR = ["Variável", "n", "Mín", "P10", "Q1", "Mediana", "Média", "Q3", "P90", "Máx", "Desv. pad.", "CV", "Assim."];
function statsRow(label, s) {
  if (!s || !s.n) return [label, 0, "-", "-", "-", "-", "-", "-", "-", "-", "-", "-", "-"];
  return [label, s.n, fmt(s.min, 3), fmt(s.p10, 3), fmt(s.q1, 3), fmt(s.median, 3), fmt(s.mean, 3), fmt(s.q3, 3), fmt(s.p90, 3), fmt(s.max, 3), fmt(s.std, 3), fmt(s.cv, 2), fmt(s.skew, 2)];
}

const RENDER = {
  parecer(el) {
    const R = S.out.results;
    el.innerHTML = `<div class="card"><div class="card-head"><h2>Checklist de validação</h2></div>
      <div class="filter-row" id="flt">${["Todos", CRITICO, ATENCAO, OK].map((f, i) => `<button class="btn sm ${i === 0 ? "primary" : ""}" data-f="${f}">${f}</button>`).join("")}</div>
      <div id="chk"></div></div>
      <div class="card"><div class="card-head"><h2>Recomendações para a estimativa</h2></div><ol class="rec">${R.recommendations.map((r) => `<li>${esc(r)}</li>`).join("")}</ol></div>`;
    const draw = (f) => {
      const rows = R.checks.filter((c) => f === "Todos" || c.status === f).map((c) => [c.categoria, c.item, badge(c.status), c.detalhe, c.recomendacao]);
      $("#chk").innerHTML = table(["Categoria", "Item", "Situação", "Detalhe", "Recomendação"], rows);
    };
    $$("#flt button").forEach((b) => b.addEventListener("click", () => { $$("#flt button").forEach((x) => x.classList.toggle("primary", x === b)); draw(b.dataset.f); }));
    draw("Todos");
  },

  banco(el) {
    const R = S.out.results, iv = R.intervals, dh = R.drillhole;
    let h = "";
    if (dh) {
      const q = dh.litho_qc;
      h += `<h3 style="margin-top:0">Tabelas de furos</h3>` + table(["Tabela", "Registros", "Observação"], [
        ["Collar", dh.n_collar, `${plu(dh.dup_collar.length, "furo repetido", "furos repetidos")}, ${dh.collar_no_assay.length} sem assay, ${plu(dh.twin_collars, "par", "pares")} de bocas a menos de 1 m`],
        ["Survey", dh.n_survey, `${plu(dh.no_survey.length, "furo", "furos")} sem survey, ${plu(dh.doglegs.length, "dogleg", "doglegs")} acima do limite, ${plu(dh.survey_bad, "estação descartada", "estações descartadas")}`],
        ["Litologia", dh.n_litho ?? 0, q ? `${q.invalid} com FROM >= TO, ${plu(q.overlaps, "sobreposição", "sobreposições")}, ${plu(q.gaps, "lacuna", "lacunas")}` : "não carregada"],
        ["Assay", R.n_rows + dh.n_orphan_assay_rows, `${plu(dh.n_orphan_assay_rows, "amostra", "amostras")} de furos fora do collar, ${dh.assay_beyond_eoh} abaixo da profundidade final, ${dh.assay_no_litho ?? 0} sem litologia`],
      ], [1]);
      h += table(["Item", "Situação", "Detalhe", "Recomendação"], R.checks.filter((c) => c.categoria === "Furos").map((c) => [c.item, badge(c.status), c.detalhe, c.recomendacao]));
      h += `<div class="charts">${chartDiv("ch-traces", "tall")}<div>` + table(["Litologia", "Domínio", "Amostras"],
        Object.entries(dh.litho_codes).map(([k, n]) => [k, dh.domain_map[k] ?? k, n]), [2])
        + `<p class="muted small">Desurvey por mínima curvatura. A litologia de cada amostra é a de maior sobreposição com o intervalo. ${R.n_excluded_domain} amostras marcadas como SEM_LITO ou "-" ficaram fora da análise.</p></div></div>`;
      if (dh.doglegs.length) h += "<h3>Doglegs acima do limite</h3>" + table(["Furo", "Profundidade (m)", "Severidade (°/30 m)"], dh.doglegs.map((d) => [d.hole, fmt(d.depth, 1), fmt(d.severity, 1)]), [1, 2]);
      h += "<h3>Banco de amostras</h3>";
    }
    h += `<div class="charts three">${chartDiv("ch-miss")}${R.lengths ? chartDiv("ch-len") : ""}${R.closure ? chartDiv("ch-clo") : ""}</div>`;
    h += "<h3>Valores ausentes e códigos especiais</h3>" + table(["Variável", "Ausentes", "% ausente", "Códigos sem dado", "Abaixo do LD", "Outros negativos", "Texto não numérico"],
      R.missing.map((m, i) => { const s = R.sentinels[i]; return [m.variable, m.missing, fmt(m.missing_pct, 2), s.sentinels, s.below_ld, s.other_negative, s.non_numeric]; }), [1, 2, 3, 4, 5, 6]);
    h += "<h3>Limites físicos</h3>" + table(["Variável", "Mínimo aceito", "Máximo aceito", "Fora do limite", "Valores"],
      R.ranges.map((r) => [r.variable, fmt(r.min_allowed, 1), fmt(r.max_allowed, 1), r.n_out, r.values.map((x) => fmt(x, 3)).join("; ")]), [1, 2, 3]);
    if (R.closure) h += `<h3>Fechamento químico por domínio (${R.closure.variables.join(" + ")})</h3>` + table(["Domínio", "Amostras", "% fora da faixa", "Soma média (%)"],
      Object.entries(R.closure.by_domain).map(([d, b]) => [d, b.n, fmt(b.pct_out, 1), fmt(b.mean)]), [1, 2, 3]);
    if (iv) {
      h += `<h3>Intervalos</h3><p>${iv.holes} furos, ${fmt(iv.drilled_length, 0)} m amostrados. ${iv.invalid} intervalos com FROM >= TO, ${iv.overlaps} sobreposições, ${iv.gaps} lacunas (${fmt(iv.gap_length, 1)} m). ${R.n_removed} linhas saíram da análise (duplicatas, intervalos inválidos e sobrepostos).</p>`;
      if (iv.overlap_list.length) h += table(["Furo", "FROM", "TO anterior"], iv.overlap_list.slice(0, 100).map((o) => [o.hole, fmt(o.from), fmt(o.prev_to)]), [1, 2]);
      if (iv.gap_list.length) h += "<h3>Lacunas</h3>" + table(["Furo", "De", "Até", "Comprimento (m)"], iv.gap_list.slice(0, 200).map((g) => [g.hole, fmt(g.from), fmt(g.to), fmt(g.length)]), [1, 2, 3]);
    }
    if (R.lengths) h += "<h3>Comprimentos de amostra mais frequentes</h3>" + table(["Comprimento (m)", "Amostras", "% do total"],
      [...R.lengths.table].sort((a, b) => b.n - a.n).slice(0, 12).map((t) => [fmt(t.length), t.n, fmt(100 * t.n / R.lengths.n, 1)]), [0, 1, 2]);
    el.innerHTML = h;
    if (dh) plot($("#ch-traces"), C.tracesFig(dh));
    plot($("#ch-miss"), C.barMissing(R));
    if (R.lengths) plot($("#ch-len"), C.lengthsHist(R.lengths.lengths, R.lengths.mode));
    if (R.closure) {
      plot($("#ch-clo"), C.closureHist(R.closure, R.closure.row_domain || R.closure.total.map(() => "TODOS"), S.colors));
    }
  },

  estat(el) {
    const R = S.out.results;
    el.innerHTML = `<div class="controls">${selHTML("st-d", "Domínio", R.domains, R.domains[0])}${selHTML("st-v", "Variável", R.variables, R.primary)}
      ${selHTML("st-b", "Base da tabela", [["decl", "Compostos desagrupados"], ["comp", "Compostos sem peso"], ["raw", "Amostras (pond. comprimento)"]], "decl")}
      ${selHTML("st-log", "Eixo do histograma", [["auto", "Automático"], ["lin", "Linear"], ["log", "Logarítmico"]], "auto")}</div>
      <div class="charts">${chartDiv("ch-hist")}${chartDiv("ch-prob")}</div><div class="charts" style="margin-top:14px">${chartDiv("ch-box")}</div>
      <h3 id="st-t1"></h3><div id="st-tab1"></div><h3 id="st-t2"></h3><div id="st-tab2"></div>`;
    const draw = () => {
      const d = $("#st-d").value, v = $("#st-v").value, b = $("#st-b").value, lg = $("#st-log").value;
      const comp = S.out.comp;
      plot($("#ch-hist"), C.histogram(comp, d, v, R.stats, S.colors, lg === "auto" ? null : lg === "log"));
      plot($("#ch-prob"), C.probability(comp, R.domains, v, S.colors));
      plot($("#ch-box"), C.boxplots(comp, R.domains, v, S.colors));
      const bl = { decl: "compostos desagrupados", comp: "compostos sem peso", raw: "amostras ponderadas pelo comprimento" }[b];
      $("#st-t1").textContent = `Todas as variáveis em ${d} (${bl})`;
      $("#st-tab1").innerHTML = table(STATS_HDR, R.variables.map((x) => statsRow(x, R.stats[b][d][x])), range(1, 13));
      $("#st-t2").textContent = `${v} em todos os domínios (${bl})`;
      $("#st-tab2").innerHTML = table(["Domínio", ...STATS_HDR.slice(1)], [...R.domains, "TODOS"].map((x) => statsRow(x, R.stats[b][x][v])), range(1, 13));
    };
    ["#st-d", "#st-v", "#st-b", "#st-log"].forEach((s) => $(s).addEventListener("change", draw));
    draw();
  },

  extremos(el) {
    const R = S.out.results;
    el.innerHTML = `<div class="controls">${selHTML("ex-d", "Domínio", R.domains, R.domains[0])}${selHTML("ex-v", "Variável", R.variables, firstCapVar(R) || R.primary)}</div>
      <div id="ex-msg"></div><div class="charts">${chartDiv("ch-exprob")}${chartDiv("ch-dec")}</div>
      <h3>Efeito do corte por percentil</h3><div id="ex-cap"></div><h3>Decis e percentis do decil superior</h3><div id="ex-dec"></div>`;
    const firstD = Object.entries(R.outliers).find(([, dd]) => Object.values(dd).some((o) => o && o.needs_cap));
    if (firstD) $("#ex-d").value = firstD[0];
    const draw = () => {
      const d = $("#ex-d").value, v = $("#ex-v").value, o = R.outliers[d][v];
      if (!o) { $("#ex-msg").innerHTML = '<div class="note">Menos de 20 compostos: análise de extremos não se aplica.</div>'; ["#ex-cap", "#ex-dec"].forEach((s) => { $(s).innerHTML = ""; }); return; }
      const s = o.suggestion;
      $("#ex-msg").innerHTML = o.needs_cap
        ? `<div class="note"><b>Corte sugerido: ${fmt(s.cap, 3)}</b> (P${fmt(s.percentile, 1)}), ${s.n_capped} compostos afetados, perda de ${fmt(s.metal_loss_pct, 1)}% do metal, CV de ${fmt(s.cv_before)} para ${fmt(s.cv_after)}. Motivo: ${esc(o.reasons.join("; "))}.</div>`
        : `<div class="note">Sem indicação de corte pelos critérios de Parrish${o.skew_positive ? "" : " (distribuição sem assimetria positiva)"}.</div>`;
      plot($("#ch-exprob"), C.probability(S.out.comp, R.domains, v, S.colors, s ? s.cap : null, d));
      plot($("#ch-dec"), C.decileBars(o, v, d));
      $("#ex-cap").innerHTML = table(["Percentil", "Corte", "Compostos cortados", "Perda de metal (%)", "Média antes", "Média depois", "CV antes", "CV depois"],
        o.cap_table.map((t) => [fmt(t.percentile, 1), fmt(t.cap, 4), t.n_capped, fmt(t.metal_loss_pct, 2), fmt(t.mean_before, 4), fmt(t.mean_after, 4), fmt(t.cv_before), fmt(t.cv_after)]), range(0, 8));
      $("#ex-dec").innerHTML = `<div class="charts">` + table(["Decil", "Mín", "Máx", "Média", "% metal"], o.deciles.map((x) => [x.decile, fmt(x.min, 4), fmt(x.max, 4), fmt(x.mean, 4), fmt(x.metal_pct, 1)]), [0, 1, 2, 3, 4])
        + table(["Percentil", "Máx", "% metal"], o.top_percentiles.map((x) => [x.percentile, fmt(x.max, 4), fmt(x.metal_pct, 2)]), [0, 1, 2]) + "</div>";
    };
    ["#ex-d", "#ex-v"].forEach((s) => $(s).addEventListener("change", draw));
    draw();
  },

  corr(el) {
    const R = S.out.results;
    const vs = R.variables;
    el.innerHTML = `<div class="controls">${selHTML("co-d", "Domínio", [["__all", "Todos"], ...R.domains], "__all")}${selHTML("co-m", "Coeficiente", [["pearson", "Pearson"], ["spearman", "Spearman (todos)"]], "pearson")}
      ${selHTML("co-x", "Dispersão: eixo X", vs, R.primary)}${selHTML("co-y", "eixo Y", vs, vs.find((v) => v !== R.primary) || vs[0])}</div>
      <div class="charts">${chartDiv("ch-heat")}${chartDiv("ch-sc")}</div>`;
    const draw = () => {
      const d = $("#co-d").value, mth = $("#co-m").value;
      const mtx = mth === "spearman" ? R.corr.spearman : d === "__all" ? R.corr.pearson : R.corr.by_domain[d];
      plot($("#ch-heat"), C.heatmap(mtx, vs, `Correlação ${mth === "spearman" ? "de Spearman" : "de Pearson"}${d !== "__all" && mth !== "spearman" ? " em " + d : ""}`));
      const doms = d === "__all" ? R.domains : [d];
      plot($("#ch-sc"), C.scatter(S.out.comp, doms, $("#co-x").value, $("#co-y").value, S.colors));
    };
    ["#co-d", "#co-m", "#co-x", "#co-y"].forEach((s) => $(s).addEventListener("change", draw));
    draw();
  },

  espacial(el) {
    const R = S.out.results, sp = R.spacing;
    el.innerHTML = `<div class="controls">${selHTML("sp-v", "Variável", R.variables, R.primary)}${selHTML("sp-c", "Cor no 3D", [["valor", "Teor"], ["dominio", "Domínio"]], "valor")}${selHTML("sp-d", "Domínio", [["__all", "Todos"], ...R.domains], "__all")}</div>
      ${sp ? `<div class="note">Espaçamento entre furos (vizinho mais próximo em planta): mediana ${fmt(sp.median, 0)} m, P10 ${fmt(sp.p10, 0)} m, P90 ${fmt(sp.p90, 0)} m, mínimo ${fmt(sp.min, 0)} m, ${sp.n_holes} furos.</div>` : ""}
      <div class="charts">${chartDiv("ch-plan")}${chartDiv("ch-xz")}</div><div class="charts" style="margin-top:14px">${chartDiv("ch-yz")}${chartDiv("ch-3d", "tall")}</div>`;
    const draw = () => {
      const v = $("#sp-v").value, d = $("#sp-d").value;
      const comp = d === "__all" ? S.out.comp : S.out.comp.filter((c) => c.DOMAIN === d);
      plot($("#ch-plan"), C.planView(comp, v));
      plot($("#ch-xz"), C.section(comp, v, "X"));
      plot($("#ch-yz"), C.section(comp, v, "Y"));
      plot($("#ch-3d"), C.view3d(comp, v, $("#sp-c").value, S.colors));
    };
    ["#sp-v", "#sp-c", "#sp-d"].forEach((s) => $(s).addEventListener("change", draw));
    draw();
  },

  declus(el) {
    const R = S.out.results;
    const modeTxt = { min: "mínimo (malha adensada em zona rica)", max: "máximo (malha adensada em zona pobre)", neutro: "curva plana; célula no espaçamento nominal" };
    el.innerHTML = `<div class="note">Desagrupamento por células no estilo do DECLUS (GSLIB), por domínio, com ${S.lastCfg.decluster_offsets || 5} deslocamentos de origem. A célula escolhida é a que leva a média de ${esc(R.primary)} ao extremo coerente com o agrupamento. Os pesos valem para todas as variáveis.</div>
      <div class="charts">${chartDiv("ch-dc", "tall")}</div>` +
      table(["Domínio", "Média simples", "Média desagrupada", "Diferença (%)", "Célula (m)", "Critério"],
        Object.entries(R.decluster).map(([d, r]) => [d, fmt(r.naive, 3), fmt(r.declustered_mean, 3), fmt(r.diff_pct, 2), fmt(r.best_size, 0), modeTxt[r.mode] + (r.at_edge ? ", no limite da faixa" : "")]), [1, 2, 3, 4]);
    plot($("#ch-dc"), C.declusterCurves(R, S.colors, R.primary));
  },

  swath(el) {
    const R = S.out.results;
    el.innerHTML = `<div class="controls">${selHTML("sw-d", "Domínio", R.domains, R.domains[0])}${selHTML("sw-v", "Variável", R.variables, R.primary)}</div>
      <div class="charts three">${chartDiv("ch-swx")}${chartDiv("ch-swy")}${chartDiv("ch-swz")}</div><h3>Tendência linear das médias desagrupadas</h3><div id="sw-t"></div>`;
    const draw = () => {
      const d = $("#sw-d").value, v = $("#sw-v").value, sw = R.swath[d][v];
      plot($("#ch-swx"), C.swathFig(sw.X, v, "X", d)); plot($("#ch-swy"), C.swathFig(sw.Y, v, "Y", d)); plot($("#ch-swz"), C.swathFig(sw.Z, v, "Z", d));
      $("#sw-t").innerHTML = table(["Direção", "Fatias", "R²", "Variação ao longo da direção (% da média)"],
        ["X", "Y", "Z"].map((a) => { const s = sw[a]; return [a, s ? s.centers.length : "-", s && s.trend ? fmt(s.trend.r2) : "-", s && s.trend ? fmt(s.trend.change_pct, 1) : "-"]; }), [1, 2, 3]);
    };
    ["#sw-d", "#sw-v"].forEach((s) => $(s).addEventListener("change", draw));
    draw();
  },

  contatos(el) {
    const R = S.out.results;
    const domChecks = R.checks.filter((c) => ["Domínios", "Suporte"].includes(c.categoria));
    el.innerHTML = `<div class="controls">${selHTML("ct-v", "Variável", R.variables, R.primary)}</div><div class="charts" id="ct-charts"></div><div id="ct-t"></div>
      <h3>Suporte e tamanho dos domínios</h3>` + table(["Item", "Situação", "Detalhe", "Recomendação"], domChecks.map((c) => [c.item, badge(c.status), c.detalhe, c.recomendacao]));
    const draw = () => {
      const v = $("#ct-v").value, cts = R.contacts[v] || [];
      $("#ct-charts").innerHTML = cts.length ? cts.map((_, i) => chartDiv("ch-ct" + i)).join("") : '<p class="muted">Sem contatos suficientes entre domínios (ou sem FROM/TO).</p>';
      cts.forEach((c, i) => plot($("#ch-ct" + i), C.contactFig(c, v)));
      $("#ct-t").innerHTML = cts.length ? table(["Contato", "Compostos", "Salto no contato", "Gradiente nas bordas", "Tipo"], cts.map((c) => [c.pair.join(" x "), c.n, fmt(c.jump, 3), fmt(c.gradient, 3), c.kind]), [1, 2, 3]) : "";
    };
    $("#ct-v").addEventListener("change", draw);
    draw();
  },

  vario(el) {
    const R = S.out.results, vp = R.vario_params;
    const doms = Object.keys(R.vario);
    if (!doms.length) { el.innerHTML = '<p class="muted">Nenhum domínio com compostos suficientes para variografia.</p>'; return; }
    el.innerHTML = `<div class="controls">${selHTML("va-d", "Domínio", doms, doms.includes(bestDomain(R)) ? bestDomain(R) : doms[0])}${selHTML("va-v", "Variável", R.variables, R.primary)}
      <label class="f">Lag (m)<input type="number" id="va-lag" step="any" value="${vp.lag}" style="width:90px"></label>
      <label class="f">Nº de lags<input type="number" id="va-n" value="${vp.nlags}" style="width:80px"></label>
      <label class="f">Tol. angular (°)<input type="number" id="va-tol" step="any" value="${vp.ang_tol}" style="width:90px"></label>
      <button class="btn sm" id="va-re">Recalcular</button></div>
      <div class="note">Down-hole com lag igual ao composto (${fmt(vp.dh_lag, 2)} m). Horizontais com pares de até ${fmt(vp.dip_tol, 0)}° de mergulho e banda de ${fmt(vp.bandwidth, 0)} m. Ajuste preliminar: pepita ancorada no down-hole e uma estrutura esférica, com peso N/h. Linha pontilhada = variância desagrupada.</div>
      <div class="charts three">${chartDiv("ch-vdh")}${chartDiv("ch-vom")}${chartDiv("ch-vdir")}</div><h3 id="va-tt"></h3><div id="va-t"></div>`;
    const draw = () => {
      const d = $("#va-d").value, v = $("#va-v").value;
      const ex = R.vario[d], fit = R.vario_fit[d][v];
      plot($("#ch-vdh"), C.varioFig(ex, fit, v, "DH", `Down-hole: ${v} em ${d}`));
      plot($("#ch-vom"), C.varioFig(ex, fit, v, "OMNI", "Omnidirecional horizontal"));
      plot($("#ch-vdir"), C.varioDirs(ex, fit, v, vp.azimuths));
      $("#va-tt").textContent = `Parâmetros preliminares em ${d}` + (ex.stride > 1 ? ` (1 a cada ${ex.stride} furos)` : "");
      $("#va-t").innerHTML = table(["Variável", "Variância", "Pepita", "Pepita (%)", "Alcance DH (m)", "C horizontal", "Alcance horiz. (m)", ...vp.azimuths.map((a) => `Alcance Az ${a}° (m)`)],
        R.variables.map((x) => { const f = R.vario_fit[d][x]; const fd = f.downhole, fo = f.omni;
          return [x, fmt(f.variance, 4), fd ? fmt(fd.nugget, 4) : "-", fd ? fmt(fd.rel_nugget * 100, 0) : "-", fd ? fmt(fd.range, 1) : "-", fo ? fmt(fo.sill, 4) : "-", fo ? fmt(fo.range, 0) : "-",
            ...vp.azimuths.map((a) => (f.directional["AZ" + a] ? fmt(f.directional["AZ" + a].range, 0) : "-"))]; }), range(1, 7 + vp.azimuths.length));
    };
    ["#va-d", "#va-v"].forEach((s) => $(s).addEventListener("change", draw));
    $("#va-re").addEventListener("click", () => {
      const cfg = { ...S.lastCfg, vario_lag: Number($("#va-lag").value) || null, vario_nlags: Math.round(Number($("#va-n").value)) || 12, vario_ang_tol: Number($("#va-tol").value) || 22.5 };
      const keepD = $("#va-d").value, keepV = $("#va-v").value;
      $$('[data-adv="vario_lag"]').forEach((i) => { i.value = cfg.vario_lag ?? ""; });
      $$('[data-adv="vario_nlags"]').forEach((i) => { i.value = cfg.vario_nlags; });
      $$('[data-adv="vario_ang_tol"]').forEach((i) => { i.value = cfg.vario_ang_tol; });
      run(S.lastJob, cfg, () => {
        openTab("vario");
        if ([...$("#va-d").options].some((o) => o.value === keepD)) $("#va-d").value = keepD;
        $("#va-v").value = keepV;
        $("#va-d").dispatchEvent(new Event("change"));
        $("#tabs").scrollIntoView({ behavior: "smooth" });
      });
    });
    draw();
  },
};

function range(a, b) { const o = []; for (let i = a; i < b; i++) o.push(i); return o; }
function firstCapVar(R) { for (const dd of Object.values(R.outliers)) for (const [v, o] of Object.entries(dd)) if (o && o.needs_cap) return v; return null; }
function bestDomain(R) { let best = null, n = -1; for (const d of R.domains) { const k = R.stats.comp[d][R.primary].n || 0; if (k > n) { n = k; best = d; } } return best; }

// -------------------------------------------------------------------- exportar
function exportXlsx() {
  if (!window.XLSX) { toast("Biblioteca de Excel não carregou."); return; }
  const R = S.out.results, X = window.XLSX, wb = X.utils.book_new();
  const add = (name, rows) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows), name);
  add("Checklist", R.checks.map((c) => ({ Categoria: c.categoria, Item: c.item, Situacao: c.status, Detalhe: c.detalhe, Recomendacao: c.recomendacao })));
  add("Recomendacoes", R.recommendations.map((r, i) => ({ N: i + 1, Recomendacao: r })));
  for (const [k, lab] of [["decl", "Estat_desagrupada"], ["comp", "Estat_compostos"], ["raw", "Estat_amostras"]]) {
    const rows = [];
    for (const [d, dd] of Object.entries(R.stats[k])) for (const [v, s] of Object.entries(dd)) rows.push({ Dominio: d, Variavel: v, ...s });
    add(lab, rows);
  }
  add("Desagrupamento", Object.entries(R.decluster).map(([d, r]) => ({ Dominio: d, Media_simples: r.naive, Media_desagrupada: r.declustered_mean, Diferenca_pct: r.diff_pct, Celula_m: r.best_size, Criterio: r.mode })));
  const vrows = [];
  for (const [d, fits] of Object.entries(R.vario_fit)) for (const [v, f] of Object.entries(fits)) vrows.push({ Dominio: d, Variavel: v, Variancia: f.variance,
    Pepita: f.downhole?.nugget, Pepita_rel: f.downhole?.rel_nugget, Alcance_DH: f.downhole?.range, C_horiz: f.omni?.sill, Alcance_horiz: f.omni?.range,
    ...Object.fromEntries(Object.entries(f.directional).map(([k, x]) => ["Alcance_" + k, x?.range])) });
  add("Variogramas", vrows);
  const caps = [];
  for (const [d, dd] of Object.entries(R.outliers)) for (const [v, o] of Object.entries(dd)) if (o) for (const t of o.cap_table) caps.push({ Dominio: d, Variavel: v, Sugerido: o.suggestion && o.suggestion.percentile === t.percentile ? "sim" : "", ...t });
  add("Cortes", caps);
  add("Compostos", S.out.comp);
  X.writeFile(wb, "geoeda_resultados.xlsx");
}

function toCSV(rows) {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  return [cols.join(","), ...rows.map((r) => cols.map((c) => { const v = r[c]; if (typeof v === "number") return Number.isFinite(v) ? String(v) : ""; const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(","))].join("\n");
}

async function exportReport() {
  const btn = $("#exp-report"); btn.disabled = true; const old = btn.textContent; btn.textContent = "Gerando relatório...";
  try {
    const { buildReport } = await import("./report.js");
    const html = await buildReport(S, (msg) => { btn.textContent = msg; });
    download("relatorio_geoeda.html", html, "text/html;charset=utf-8");
    toast("Relatório gerado. Abra no navegador e use Imprimir > Salvar como PDF.", 4500);
  } catch (e) { console.error(e); toast("Falha ao gerar relatório: " + e.message, 5000); }
  btn.disabled = false; btn.textContent = old;
}

// ----------------------------------------------------------------------- eventos
function init() {
  $$("#mode button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  for (const el of $$(".slot")) {
    const slot = el.dataset.slot;
    $("input", el).addEventListener("change", (e) => e.target.files[0] && loadSlot(slot, e.target.files[0]));
    ["dragenter", "dragover"].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => el.addEventListener(ev, (e) => { e.preventDefault(); el.classList.remove("over"); }));
    el.addEventListener("drop", (e) => e.dataTransfer.files[0] && loadSlot(slot, e.dataTransfer.files[0]));
  }
  $("#btn-sample4").addEventListener("click", loadSample4);
  const drop = $("#drop");
  $("#file").addEventListener("change", (e) => e.target.files[0] && loadFile(e.target.files[0]));
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => e.dataTransfer.files[0] && loadFile(e.dataTransfer.files[0]));
  $("#btn-sample").addEventListener("click", loadSample);
  $("#sheet").addEventListener("change", (e) => readSheet(e.target.value));
  $("#btn-run").addEventListener("click", () => run());
  $("#exp-report").addEventListener("click", exportReport);
  $("#exp-xlsx").addEventListener("click", exportXlsx);
  $("#exp-comp").addEventListener("click", () => download("geoeda_compostos.csv", toCSV(S.out.comp), "text/csv"));
  $("#exp-clean").addEventListener("click", () => download("geoeda_banco_validado.csv", toCSV(S.out.clean), "text/csv"));
  $("#exp-json").addEventListener("click", () => download("geoeda_resultados.json", JSON.stringify(S.out.results, (k, v) => (typeof v === "number" && !Number.isFinite(v) ? null : v)), "application/json"));
  $("#lnk-help").addEventListener("click", (e) => { e.preventDefault(); const a = $("#ajuda"); a.classList.toggle("hidden"); if (!a.classList.contains("hidden")) a.scrollIntoView({ behavior: "smooth" }); });
  if (!window.Papa || !window.Plotly) toast("Algumas bibliotecas não carregaram. Verifique a conexão.", 5000);
  const qs = new URLSearchParams(location.search);
  if (qs.has("exemplo")) {
    if (qs.get("exemplo") === "unica") { setMode("single"); loadSample().then(() => run()); }
    else loadSample4().then(() => run());
  }
}
init();
