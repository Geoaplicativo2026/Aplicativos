"""Parâmetros padrão do GeoEDA.

Tudo aqui pode ser sobrescrito ao criar o objeto GeoEDA (argumento ``config``).
Os mesmos valores estão replicados em ``geoeda/js/engine.js`` para que o app web
e o pacote Python cheguem aos mesmos números.
"""

from copy import deepcopy

# Nomes de coluna reconhecidos automaticamente (comparação sem acento, maiúsculas).
ALIASES = {
    "hole": ["HOLEID", "HOLE_ID", "BHID", "FURO", "ID_FURO", "IDFURO", "DHID", "HOLE", "SONDAGEM", "ID"],
    "x": ["X", "MIDX", "MID_X", "XM", "EAST", "EASTING", "LESTE", "ESTE", "COORD_X", "XCOLLAR"],
    "y": ["Y", "MIDY", "MID_Y", "YM", "NORTH", "NORTHING", "NORTE", "COORD_Y", "YCOLLAR"],
    "z": ["Z", "MIDZ", "MID_Z", "ZM", "ELEV", "ELEVATION", "COTA", "RL", "COORD_Z", "ZCOLLAR"],
    "from_": ["FROM", "DE", "INICIO", "DE_M", "FROM_M", "PROF_INI", "DEPTH_FROM"],
    "to": ["TO", "ATE", "A", "FIM", "ATE_M", "TO_M", "PROF_FIM", "DEPTH_TO"],
    "domain": ["DOMINIO", "DOMAIN", "DOM", "ZONA", "ZONE", "ESTDOM", "COD_DOM"],
    "litho": ["LITO", "LITOLOGIA", "LITH", "LITHO", "ROCK", "ROCHA", "LITOTIPO"],
}

# Variáveis químicas típicas de minério de ferro (reconhecidas pelo nome).
KNOWN_VARIABLES = ["FE", "SIO2", "AL2O3", "P", "MN", "PPC", "LOI", "TIO2", "CAO", "MGO",
                   "FEO", "DENS", "DENSIDADE", "DS", "RECUP", "GRAN"]

# Limites físicos (min, max) por variável. Valores fora disso são erro de banco.
PHYSICAL_LIMITS = {
    "FE": (0.0, 72.4),      # 72,4 % = Fe na magnetita pura; hematita pura = 69,94 %
    "SIO2": (0.0, 100.0),
    "AL2O3": (0.0, 60.0),
    "P": (0.0, 20.0),
    "MN": (0.0, 70.0),
    "PPC": (0.0, 40.0),
    "LOI": (0.0, 40.0),
    "TIO2": (0.0, 60.0),
    "CAO": (0.0, 60.0),
    "MGO": (0.0, 50.0),
    "DENS": (1.0, 5.5),
    "DENSIDADE": (1.0, 5.5),
    "DS": (1.0, 5.5),
}

DEFAULTS = {
    # Códigos numéricos usados como "sem dado" em bancos de sondagem.
    "sentinels": [-99, -999, -9999, -99.99, -999.99, -1e20, -1e30, 9999, 99999],
    # Valores negativos com módulo até este limite são tratados como "< LD".
    "ld_negative_max": 1.0,
    # Fechamento químico aceito (soma dos óxidos, %).
    "closure_range": (98.0, 102.0),
    # Fatores de conversão elemento -> óxido para o fechamento.
    "closure_factors": {"FE": 1.4297, "SIO2": 1.0, "AL2O3": 1.0, "P": 2.2914,
                        "MN": 1.2912, "PPC": 1.0, "LOI": 1.0, "TIO2": 1.0, "CAO": 1.0, "MGO": 1.0},
    # Tolerância (m) para considerar dois intervalos contíguos.
    "gap_tol": 0.01,
    # Compositagem best-fit: comprimento nominal (None = moda dos comprimentos).
    "composite_length": None,
    # Fração mínima do composto com dado para aceitar o valor.
    "composite_min_coverage": 0.5,
    # Declusterização por células.
    "decluster_ncell": 25,
    "decluster_offsets": 5,
    "decluster_zratio": None,   # None = células 2D (planta). Número = razão Z/XY.
    # Outliers.
    "cap_percentiles": [95.0, 97.5, 99.0, 99.5, 99.9],
    "parrish_top_decile": 40.0,      # % do metal no decil superior
    "parrish_top_percentile": 10.0,  # % do metal no percentil superior
    "parrish_ratio": 2.3,            # decil 10 / decil 9
    # Variografia.
    "vario_nlags": 12,
    "vario_lag": None,        # None = automático (espaçamento médio entre furos / 2)
    "vario_lag_tol": 0.5,     # fração do lag
    "vario_ang_tol": 22.5,    # graus
    "vario_bandwidth": None,  # None = 2 x lag
    "vario_dip_tol": 10.0,    # graus (direções horizontais)
    "vario_max_pairs_samples": 6000,  # acima disso sorteia amostras para variografia
    "vario_azimuths": [0.0, 45.0, 90.0, 135.0],
    # Swath.
    "swath_n": 15,
    # Contatos.
    "contact_max_dist": 20.0,
    "contact_bin": 2.0,
    # Critérios do relatório.
    "min_samples_domain": 30,
    "warn_samples_domain": 100,
    "missing_warn": 5.0,
    "missing_crit": 20.0,
    "closure_warn": 5.0,
    "closure_crit": 15.0,
    "gap_warn": 5.0,
    "cv_warn": 1.0,
    "cv_crit": 2.0,
    "cluster_warn": 2.0,       # % de diferença entre média simples e desagrupada
    "nugget_warn": 0.5,        # efeito pepita relativo
    "metal_conservation_tol": 0.5,  # % de diferença composto x amostra
    "length_grade_corr_warn": 0.3,
    "trend_r2_warn": 0.5,
    "trend_change_warn": 15.0,  # % da média
    "seed": 12345,
    # Domínios que ficam fora da análise (litologia ausente ou marcada com "-").
    "exclude_domains": ["SEM_LITO", "-"],
}


def make_config(overrides=None):
    cfg = deepcopy(DEFAULTS)
    if overrides:
        cfg.update(overrides)
    return cfg
