# geoeda (pacote Python)

Motor de análise do GeoEDA para Python e Google Colab. Instalação direto do GitHub:

```bash
pip install "geoeda[docx] @ git+https://github.com/Geoaplicativo2026/Aplicativos.git#subdirectory=geoeda/python"
```

```python
from geoeda import GeoEDA, read_table, load_sample

eda = GeoEDA.from_tables(read_table("collar.csv"), read_table("survey.csv"),
                         read_table("litologia.csv"), read_table("assay.csv"),
                         domain_map={"HF": "HEMATITA", "IF": "ITABIRITO"}).run()
# tabela única já desurveyada: GeoEDA(read_table("amostras.csv")).run()
print(eda.summary())
eda.report_html("relatorio_eda.html")
eda.report_docx("relatorio_eda.docx")
eda.export_excel("geoeda_resultados.xlsx")
```

Documentação completa no README da pasta `geoeda/`.
