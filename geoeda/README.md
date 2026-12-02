# GeoEDA

Análise exploratória de dados (EDA) de bancos de sondagem e validação do banco antes da estimativa de recursos. Recebe a tabela de amostras, roda a consistência do banco, compositagem, estatística, extremos, desagrupamento, swath, contatos e variografia, e devolve um parecer (APTO, APTO COM RESSALVAS ou NÃO APTO) com checklist e recomendações para a estimativa.

O mesmo motor de cálculo existe em duas versões que dão os mesmos números:

| Onde | Como abrir |
|---|---|
| Navegador (celular ou PC) | <https://geoaplicativo2026.github.io/Aplicativos/geoeda/> |
| Google Colab | [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/Geoaplicativo2026/Aplicativos/blob/gh-pages/geoeda/notebooks/GeoEDA_Colab.ipynb) |
| Python local | `pip install "geoeda[docx] @ git+https://github.com/Geoaplicativo2026/Aplicativos.git#subdirectory=geoeda/python"` |

No app web os dados não saem do aparelho: o arquivo é lido e processado no próprio navegador, num Web Worker. O banco de exemplo (178 furos, 10.831 amostras) roda em cerca de 1,5 s num notebook comum.

Para testar sem dados próprios, use o botão "Usar banco de exemplo" ou abra direto <https://geoaplicativo2026.github.io/Aplicativos/geoeda/?exemplo>.

## Dados de entrada

Uma linha por amostra, com desurvey já feito (X, Y, Z do centro do intervalo). Aceita CSV ou TXT com separador `,`, `;` ou tabulação, vírgula decimal, e Excel (`.xlsx`, `.xls`). As colunas são reconhecidas pelo nome, sem acento e sem diferenciar maiúsculas:

| Função | Nomes reconhecidos |
|---|---|
| Furo | HOLEID, BHID, FURO, DHID, HOLE, ID |
| Coordenadas | X, MIDX, EAST, LESTE; Y, MIDY, NORTH, NORTE; Z, MIDZ, COTA, RL, ELEV |
| Intervalo | FROM, DE, INICIO; TO, ATE, A, FIM |
| Domínio | DOMINIO, DOMAIN, ZONA (na falta, usa LITO/LITOLOGIA) |
| Teores | FE, SIO2, AL2O3, P, MN, PPC, LOI, TIO2, CAO, MGO e qualquer outra coluna numérica |

O mapeamento pode ser corrigido na tela (app web) ou no dicionário `MAPA` (Colab). Sem FROM/TO a análise roda, mas sem compositagem nem contatos. Sem domínio, tudo vira uma população só, o que quase sempre mascara problemas.

Códigos -99, -999, -9999 e similares viram ausente. Negativos pequenos (até -1) e texto do tipo `<0,01` são tratados como abaixo do limite de detecção e trocados por LD/2.

## O que a análise faz

1. Consistência do banco: duplicatas, FROM >= TO, sobreposições e lacunas por furo, códigos especiais, valores ausentes, limites físicos (Fe até 72,4%, por exemplo), fechamento químico (Fe×1,4297 + SiO2 + Al2O3 + P×2,2914 + Mn×1,2912 + PPC entre 98 e 102%, com quebra por domínio) e coordenadas repetidas.
2. Suporte: distribuição dos comprimentos de amostra, correlação comprimento x teor dentro de cada domínio e compositagem best-fit no comprimento da moda, quebrando nos contatos de domínio, com teste de conservação de metal.
3. Estatística por domínio em três bases: amostras ponderadas por comprimento, compostos sem peso e compostos desagrupados. Histogramas, gráficos de probabilidade, box plots, correlação de Pearson e Spearman.
4. Valores extremos: análise de decis de Parrish (1997) e tabela de efeito do corte em P95, P97,5, P99, P99,5 e P99,9, com perda de metal e queda do CV. O corte só é sugerido para distribuição com assimetria positiva.
5. Desagrupamento por células (estilo DECLUS) por domínio, com curva média x tamanho de célula.
6. Estacionaridade: swath plots em X, Y e Z com média simples e desagrupada, e regressão linear das médias para detectar tendência.
7. Contatos: perfil de teor x distância ao contato ao longo do furo, para cada par de domínios, com classificação abrupto (hard) ou gradacional (soft).
8. Variografia: down-hole, omnidirecional horizontal e quatro direções horizontais, com número de pares por lag. Ajuste preliminar com pepita ancorada no down-hole e uma estrutura esférica.

## Critérios do parecer

| Item | Atenção | Crítico |
|---|---|---|
| FROM >= TO, sobreposição, teor fora do limite físico | | qualquer ocorrência |
| Valores ausentes por variável | ≥ 5% | ≥ 20% |
| Fechamento químico fora da faixa | ≥ 5% das amostras | ≥ 15% |
| Lacunas de amostragem | ≥ 5% do comprimento | |
| Compostos por domínio | < 100 | < 30 |
| CV por variável e domínio | ≥ 1,0 | ≥ 2,0 |
| Média simples x desagrupada | ≥ 2% de diferença | |
| Tendência no swath | R² ≥ 0,5 e variação ≥ 15% da média | |
| Pepita relativa no down-hole | ≥ 50% | |
| Diferença de média amostras x compostos | > 0,5% | |

Qualquer item crítico leva a NÃO APTO. Sem crítico e com pontos de atenção, o resultado é APTO COM RESSALVAS. Todos os limites são parâmetros editáveis (painel "Parâmetros avançados" no app, argumento `config` no Python).

## Saídas

No app web: relatório HTML autocontido (abre offline e imprime em PDF), planilha Excel com checklist, estatísticas, cortes, parâmetros de variograma e compostos, CSV de compostos com o peso de desagrupamento, CSV do banco validado e JSON com todos os resultados.

No Python/Colab: `eda.report_html()`, `eda.report_docx()` (Word, títulos em Georgia e tabelas zebradas), `eda.export_excel()`, além das tabelas `eda.checks_table()` e `eda.stats_table()` e das figuras em `geoeda.plots`.

```python
from geoeda import GeoEDA, read_table

df = read_table("banco_sondagem.csv")
eda = GeoEDA(df, domain="DOMINIO", primary="FE",
             config={"composite_length": 2.0, "closure_range": (98, 102)}).run()
print(eda.summary())
eda.report_docx("EDA_banco.docx")
```

## Estrutura

```
geoeda/
├── index.html            app web (GitHub Pages)
├── css/app.css
├── js/
│   ├── engine.js         motor de cálculo (ES module, sem dependências)
│   ├── worker.js         roda o motor fora da thread da interface
│   ├── app.js            interface
│   ├── charts.js         gráficos Plotly
│   └── report.js         relatório HTML gerado no navegador
├── python/               pacote geoeda (pip)
│   ├── geoeda/           io, qaqc, composite, stats, outliers, decluster, spatial, variogram, core, plots, report
│   │   └── data/exemplo_qf_sondagem.csv
│   └── tests/
├── notebooks/GeoEDA_Colab.ipynb
└── tests/                comparação JS x Python
```

## Testes e integração contínua

O workflow `.github/workflows/geoeda-ci.yml` roda a cada push: testes do pacote Python (pytest), execução do notebook e comparação do motor JS com o Python no banco de exemplo, cerca de 3.000 verificações cobrindo estatísticas, pesos de desagrupamento, pares e gamas dos variogramas, cortes e o texto de cada item do checklist. Para rodar localmente:

```bash
cd geoeda/python && pip install -e ".[docx,test]" && pytest -q
cd ../.. && python geoeda/tests/dump_reference.py /tmp/ref.json && node geoeda/tests/engine.test.mjs /tmp/ref.json
```

Para abrir o app no próprio computador, sirva a pasta por HTTP (o Web Worker não roda via `file://`): `python -m http.server` na raiz do repositório e acesse `http://localhost:8000/geoeda/`.

## Limites do que está aqui

O GeoEDA valida o banco para estimativa; não substitui o QA/QC analítico (padrões, brancos e duplicatas de laboratório), que precisa de tabelas próprias. O ajuste de variograma é ponto de partida, com uma estrutura só; a modelagem final continua no software de estimativa (Micromine, Leapfrog Edge, Datamine). A sugestão de corte é automática e deve ser conferida no gráfico de probabilidade e no mapa: extremos agrupados no espaço indicam subdomínio, não corte. O banco de exemplo é sintético, calibrado para minério de ferro do Quadrilátero Ferrífero, e tem erros plantados de propósito.

## Referências

- Isaaks, E. H.; Srivastava, R. M. An Introduction to Applied Geostatistics. Oxford University Press, 1989.
- Journel, A. G.; Huijbregts, C. J. Mining Geostatistics. Academic Press, 1978.
- Deutsch, C. V.; Journel, A. G. GSLIB: Geostatistical Software Library and User's Guide. 2. ed. Oxford University Press, 1998.
- Parrish, I. S. Geologist's Gordian knot: to cut or not to cut. Mining Engineering, v. 49, n. 4, p. 45-49, 1997.
- Rossi, M. E.; Deutsch, C. V. Mineral Resource Estimation. Springer, 2014.
- Abzalov, M. Applied Mining Geology. Springer, 2016.
