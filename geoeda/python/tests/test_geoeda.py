import numpy as np
import pandas as pd
import pytest

from geoeda import GeoEDA, generate_sample, load_sample
from geoeda import composite, decluster, outliers, qaqc, stats, variogram
from geoeda.io import apply_sentinels, detect_columns


@pytest.fixture(scope="module")
def eda():
    return GeoEDA(load_sample()).run()


def test_detect_columns():
    m = detect_columns(load_sample())
    assert m["hole"] == "HOLEID" and m["from_"] == "FROM" and m["to"] == "TO"
    assert m["domain"] == "DOMINIO"
    assert set(m["variables"]) == {"FE", "SIO2", "AL2O3", "P", "MN", "PPC"}


def test_sentinels_and_ld():
    df = pd.DataFrame({"P": [0.05, -99, -0.01, "<0.02", -5.0], "X": [1, 2, 3, 4, 5]})
    out, log = apply_sentinels(df, ["P"], [-99], 1.0)
    assert np.isnan(out.P[1]) and out.P[2] == pytest.approx(0.005) and out.P[3] == pytest.approx(0.01)
    assert np.isnan(out.P[4])
    assert log[0]["sentinels"] == 1 and log[0]["below_ld"] == 2 and log[0]["other_negative"] == 1


def test_planted_problems_found(eda):
    R = eda.results
    assert R["duplicates"]["exact"] == 3
    assert R["intervals"]["invalid"] == 2
    assert R["intervals"]["overlaps"] == 2
    assert R["intervals"]["gaps"] >= 8
    assert any(r["variable"] == "FE" and r["n_out"] == 1 for r in R["ranges"])
    assert R["verdict"]["status"] == "NÃO APTO"


def test_intervals_simple():
    df = pd.DataFrame({"H": ["A"] * 4, "F": [0, 2, 3.5, 6], "T": [2, 4, 6, 6]})
    r = qaqc.intervals(df, "H", "F", "T")
    assert r["invalid"] == 1 and r["overlaps"] == 1 and r["gaps"] == 0


def test_best_fit_conserves_metal():
    df = pd.DataFrame({"H": ["A"] * 5, "F": [0, 1, 2.5, 4, 5], "T": [1, 2.5, 4, 5, 7.3],
                       "X": 0.0, "Y": 0.0, "Z": [10, 9, 7, 6, 4], "V": [1, 2, 3, 4, 5.0], "D": ["a"] * 5})
    c = composite.best_fit(df, "H", "F", "T", "X", "Y", "Z", ["V"], "D", 2.0)
    assert len(c) == 4  # 7,3 m / 2 m -> 4 compostos de 1,825 m
    assert c.LENGTH.iloc[0] == pytest.approx(7.3 / 4)
    lw_raw = (df.V * (df["T"] - df.F)).sum() / 7.3
    lw_cmp = (c.V * c.LENGTH).sum() / c.LENGTH.sum()
    assert lw_cmp == pytest.approx(lw_raw)


def test_composites_break_at_domain():
    df = pd.DataFrame({"H": ["A"] * 4, "F": [0, 2, 4, 6], "T": [2, 4, 6, 8], "X": 0.0, "Y": 0.0,
                       "Z": [7, 5, 3, 1], "V": [1, 1, 5, 5.0], "D": ["a", "a", "b", "b"]})
    c = composite.best_fit(df, "H", "F", "T", "X", "Y", "Z", ["V"], "D", 3.0)
    assert list(c.DOMAIN) == ["a", "b"] and list(c.V) == [1, 5]


def test_weighted_stats():
    s = stats.describe([1, 2, 3, 4], [1, 1, 1, 1])
    assert s["mean"] == 2.5 and s["std"] == pytest.approx(np.sqrt(1.25))
    s2 = stats.describe([1, 10], [3, 1])
    assert s2["mean"] == pytest.approx(3.25)


def test_decluster_reduces_clustered_high_values():
    rng = np.random.default_rng(1)
    gx, gy = np.meshgrid(np.arange(0, 1000, 100.0), np.arange(0, 1000, 100.0))
    x, y = gx.ravel(), gy.ravel()
    v = rng.normal(10, 1, len(x))
    cx = 500 + rng.uniform(-40, 40, 60)
    cy = 500 + rng.uniform(-40, 40, 60)
    x, y = np.r_[x, cx], np.r_[y, cy]
    v = np.r_[v, rng.normal(20, 1, 60)]
    r = decluster.decluster(x, y, np.zeros_like(x), v, 100.0)
    assert r["mode"] == "min"
    assert r["declustered_mean"] < r["naive"] - 2


def test_parrish_triggers_on_extremes():
    rng = np.random.default_rng(3)
    x = np.r_[rng.lognormal(-3, 0.4, 500), [1.5, 2.0, 2.2, 2.5, 3.0]]
    o = outliers.analyse(x)
    assert o["needs_cap"] and o["suggestion"]["cv_after"] < o["suggestion"]["cv_before"]
    o2 = outliers.analyse(rng.normal(60, 2, 500))
    assert not o2["needs_cap"]


def test_variogram_pure_nugget_and_fit():
    rng = np.random.default_rng(5)
    n = 400
    X, Y = rng.uniform(0, 1000, n), rng.uniform(0, 1000, n)
    Z = np.zeros(n)
    V = rng.normal(0, 1, n)
    ex = variogram.experimental(X, Y, Z, np.arange(n), V, ["V"], lag=50, nlags=8)
    g = np.array(ex["OMNI"]["V"]["gamma"])
    assert np.all(np.abs(g - 1) < 0.25)
    h = np.linspace(10, 200, 20)
    gam = 0.2 + 0.8 * variogram.sph(h, 120)
    f = variogram.fit_spherical(h, gam, np.full(20, 100), ngrid=400)
    assert f["nugget"] == pytest.approx(0.2, abs=0.02) and f["range"] == pytest.approx(120, rel=0.03)


def test_generate_is_deterministic():
    a, b = generate_sample(7), generate_sample(7)
    pd.testing.assert_frame_equal(a, b)


def test_reports(tmp_path, eda):
    h = eda.report_html(tmp_path / "r.html")
    assert "Checklist de validação" in open(h, encoding="utf-8").read()
    eda.export_excel(tmp_path / "r.xlsx")
    pytest.importorskip("docx")
    eda.report_docx(tmp_path / "r.docx")
    assert (tmp_path / "r.docx").stat().st_size > 10000


# ------------------------------------------------------------- quatro tabelas
from geoeda.drillhole import HolePath, build_samples  # noqa: E402
from geoeda.sample_data import SAMPLE_DOMAIN_MAP, load_sample_tables  # noqa: E402


def test_desurvey_straight_and_vertical():
    v = HolePath((0, 0, 100), [0], [0], [-90])
    assert np.allclose(v.at(30), [0, 0, 70])
    s = HolePath((0, 0, 0), [0], [90], [-60])
    assert np.allclose(s.at(100), [50, 0, -86.60254], atol=1e-4)
    assert np.allclose(HolePath((0, 0, 0), [0], [90], [60]).at(100), s.at(100))  # mergulho positivo = para baixo


def test_desurvey_minimum_curvature_arc():
    L = 100.0
    p = HolePath((0, 0, 0), [0, L], [90, 90], [-90, 0])
    R = L / (np.pi / 2)
    assert np.allclose(p.P[-1], [R, 0, -R], atol=1e-6)
    m = p.at(L / 2)  # meio do arco: 45 graus
    assert np.allclose(m, [R * (1 - np.cos(np.pi / 4)), 0, -R * np.sin(np.pi / 4)], atol=1e-6)


def test_build_samples_merge_and_qc():
    collar = pd.DataFrame({"BHID": ["A", "B"], "EAST": [0, 100], "NORTH": [0, 0], "RL": [10, 10], "EOH": [10, 10]})
    survey = pd.DataFrame({"BHID": ["A"], "AT": [0], "AZI": [0], "DIP": [-90]})
    litho = pd.DataFrame({"BHID": ["A", "A"], "FROM": [0, 3.5], "TO": [3.5, 10], "ROCK": ["X", "Y"]})
    assay = pd.DataFrame({"BHID": ["A", "A", "A", "B", "C"], "FROM": [0, 2, 4, 0, 0], "TO": [2, 4, 6, 2, 2],
                          "FE": [60, 55, 40, 30, 20]})
    df, rep = build_samples(collar, survey, litho, assay, domain_map={"X": "RICO"})
    assert list(df.LITO) == ["X", "X", "Y", "SEM_LITO"] and list(df.DOMINIO) == ["RICO", "RICO", "Y", "SEM_LITO"]
    assert rep["orphan_assay"] == ["C"] and rep["no_survey"] == ["B"]
    assert rep["assay_crossing"] == 1  # 2-4 m tem 75% em X
    assert np.allclose(df.Z.iloc[0], 9.0)


def test_from_tables_sample(eda_tables=None):
    t = load_sample_tables()
    eda = GeoEDA.from_tables(t["collar"], t["survey"], t["litho"], t["assay"], domain_map=SAMPLE_DOMAIN_MAP).run()
    R = eda.results
    items = {c["item"]: c for c in R["checks"]}
    assert items["Furos fora do collar"]["status"] == "CRÍTICO"
    assert "FD9998" in items["Furos fora do collar"]["detalhe"]
    assert items["Survey"]["status"] == "ATENÇÃO" and items["Desvio do furo (dogleg)"]["status"] == "ATENÇÃO"
    assert items["Tabela de litologia"]["status"] == "CRÍTICO"
    assert R["domains"] == ["CANGA", "ESTERIL", "HEMATITA", "ITABIRITO"]
    assert R["n_excluded_domain"] > 0
