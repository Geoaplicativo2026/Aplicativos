"""Leitura de tabelas de sondagem e detecção automática de colunas."""

import io as _io
import re
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd

from .config import ALIASES, KNOWN_VARIABLES


def _norm(name):
    s = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9_]", "", s.upper().replace(" ", "_").replace("-", "_"))


def _fix_decimal_comma(df):
    """Converte colunas texto com vírgula decimal (padrão brasileiro) para número."""
    for c in df.columns:
        if not pd.api.types.is_numeric_dtype(df[c]):
            s = df[c].astype(str).str.strip()
            mask = s.str.match(r"^-?\d+(\.\d{3})*,\d+$") | s.str.match(r"^-?\d+$")
            filled = s[s.notna() & (s != "") & (s.str.lower() != "nan")]
            if len(filled) and mask[filled.index].mean() > 0.9:
                conv = pd.to_numeric(s.str.replace(".", "", regex=False).str.replace(",", ".", regex=False),
                                     errors="coerce")
                df[c] = conv
    return df


def read_table(path_or_buffer, sheet_name=0):
    """Lê CSV, TXT ou XLSX. Aceita separador ``,`` ``;`` ou tabulação e vírgula decimal."""
    name = str(getattr(path_or_buffer, "name", path_or_buffer)).lower()
    if name.endswith((".xlsx", ".xlsm", ".xls")):
        df = pd.read_excel(path_or_buffer, sheet_name=sheet_name)
    else:
        if isinstance(path_or_buffer, (str, Path)):
            raw = Path(path_or_buffer).read_bytes()
        else:
            raw = path_or_buffer.read()
            if isinstance(raw, str):
                raw = raw.encode()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("latin-1")
        first = text.splitlines()[0] if text else ""
        sep = max([",", ";", "\t"], key=first.count)
        df = pd.read_csv(_io.StringIO(text), sep=sep)
    df.columns = [str(c).strip() for c in df.columns]
    return _fix_decimal_comma(df)


def detect_columns(df):
    """Sugere o mapeamento de colunas a partir dos nomes. Retorna dict."""
    normed = {_norm(c): c for c in df.columns}
    mapping = {}
    used = set()
    for role, names in ALIASES.items():
        for n in names:
            if n in normed and normed[n] not in used:
                mapping[role] = normed[n]
                used.add(normed[n])
                break
    def numeric_like(c):
        if pd.api.types.is_numeric_dtype(df[c]):
            return True
        s = df[c].dropna().astype(str).str.strip().str.lstrip("<").str.replace(",", ".", regex=False)
        return len(s) > 0 and pd.to_numeric(s, errors="coerce").notna().mean() > 0.9

    numeric = [c for c in df.columns if c not in used and numeric_like(c)]
    known = [c for c in numeric if _norm(c) in KNOWN_VARIABLES]
    mapping["variables"] = known if known else numeric
    return mapping


def apply_sentinels(df, variables, sentinels, ld_negative_max):
    """Troca códigos de 'sem dado' por NaN e valores < LD (negativos pequenos) por |v|/2.

    Retorna (df_limpo, log) onde log é uma lista de dicionários por variável.
    """
    out = df.copy()
    log = []
    for v in variables:
        raw = out[v]
        lt_vals = pd.Series(np.nan, index=out.index)
        if not pd.api.types.is_numeric_dtype(raw):
            s = raw.astype(str).str.strip()
            lt = s.str.startswith("<")
            lt_vals[lt] = pd.to_numeric(s[lt].str[1:].str.replace(",", ".", regex=False),
                                        errors="coerce") / 2.0
            raw = raw.mask(lt, np.nan)
        col = pd.to_numeric(raw, errors="coerce")
        n_text = int(raw.notna().sum() - col.notna().sum())
        sent_mask = col.isin(sentinels) | (col <= -1e19)
        ld_mask = (col < 0) & (col >= -ld_negative_max) & ~sent_mask
        other_neg = (col < 0) & ~sent_mask & ~ld_mask
        col = col.mask(sent_mask, np.nan)
        col = col.mask(ld_mask, col.abs() / 2.0)
        col = col.mask(other_neg, np.nan)
        n_lt = int(lt_vals.notna().sum())
        col = col.where(lt_vals.isna(), lt_vals)
        out[v] = col
        log.append({"variable": v, "sentinels": int(sent_mask.sum()), "below_ld": int(ld_mask.sum()) + n_lt,
                    "other_negative": int(other_neg.sum()), "non_numeric": n_text})
    return out, log
