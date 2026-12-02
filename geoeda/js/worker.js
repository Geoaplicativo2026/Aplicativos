// Roda a análise fora da thread da interface, para a tela não travar.
import { runEDA } from "./engine.js";

self.onmessage = (e) => {
  const { rows, mapping, cfg } = e.data;
  try {
    const out = runEDA(rows, mapping, cfg, (msg, pct) => self.postMessage({ type: "progress", msg, pct }));
    self.postMessage({ type: "done", out });
  } catch (err) {
    self.postMessage({ type: "error", message: err.message, stack: err.stack });
  }
};
