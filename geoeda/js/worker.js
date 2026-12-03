// Roda a análise fora da thread da interface, para a tela não travar.
import { runEDA, runFromTables } from "./engine.js";

self.onmessage = (e) => {
  const { job, cfg } = e.data;
  const progress = (msg, pct) => self.postMessage({ type: "progress", msg, pct });
  try {
    const out = job.mode === "tables"
      ? runFromTables(job.tables, job.cols, job.domainMap, job.mapping, cfg, progress)
      : runEDA(job.rows, job.mapping, cfg, progress);
    self.postMessage({ type: "done", out });
  } catch (err) {
    self.postMessage({ type: "error", message: err.message, stack: err.stack });
  }
};
