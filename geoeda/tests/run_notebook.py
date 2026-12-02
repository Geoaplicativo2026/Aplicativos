"""Executa as células de código do notebook do Colab fora do Colab (pula linhas ! e %)."""
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("MPLBACKEND", "Agg")
nb_path = Path(__file__).resolve().parents[1] / "notebooks" / "GeoEDA_Colab.ipynb"
nb = json.loads(nb_path.read_text(encoding="utf-8"))
work = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
work.mkdir(parents=True, exist_ok=True)
os.chdir(work)
try:
    from IPython.display import display
except ImportError:
    display = print

ns = {"display": display}
for i, cell in enumerate(c for c in nb["cells"] if c["cell_type"] == "code"):
    src = "".join(cell["source"])
    src = "\n".join(l for l in src.splitlines() if not l.strip().startswith(("!", "%")))
    exec(compile(src, f"<célula {i + 1}>", "exec"), ns)
for f in ("relatorio_eda.html", "relatorio_eda.docx", "geoeda_resultados.xlsx"):
    assert Path(f).stat().st_size > 10_000, f
print("notebook executado sem erro")
