"""GeoEDA: análise exploratória de dados de sondagem e validação para estimativa de recursos."""

from .core import GeoEDA
from .io import detect_columns, read_table
from .sample_data import generate as generate_sample
from .sample_data import load_sample

__version__ = "1.0.0"
__all__ = ["GeoEDA", "read_table", "detect_columns", "load_sample", "generate_sample", "__version__"]
