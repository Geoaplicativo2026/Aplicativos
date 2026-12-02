"""Gera o JSON de referência do pacote Python para comparar com o motor JS (tests/engine.test.mjs)."""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
from geoeda import GeoEDA, load_sample  # noqa: E402


import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402


def clean(o):
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items() if not isinstance(v, (pd.Series, np.ndarray))}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if hasattr(o, "item"):
        o = o.item()
    if isinstance(o, float) and not math.isfinite(o):
        return None
    return o


eda = GeoEDA(load_sample()).run()
out = sys.argv[1] if len(sys.argv) > 1 else "reference.json"
Path(out).write_text(json.dumps(clean(eda.results), ensure_ascii=False))
print("referência gravada em", out)
