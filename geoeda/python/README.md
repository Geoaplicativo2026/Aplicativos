# geoeda (pacote Python)

Motor de análise do GeoEDA para Python e Google Colab. Instalação direto do GitHub:

```bash
pip install "geoeda[docx] @ git+https://github.com/Geoaplicativo2026/Aplicativos.git#subdirectory=geoeda/python"
```

```python
from geoeda import GeoEDA, read_table, load_sample

eda = GeoEDA(load_sample()).run()      # ou GeoEDA(read_table("meu_banco.csv"), hole="BHID", ...)
print(eda.summary())
eda.report_html("relatorio_eda.html")
eda.report_docx("relatorio_eda.docx")
eda.export_excel("geoeda_resultados.xlsx")
```

Documentação completa no README da pasta `geoeda/`.
