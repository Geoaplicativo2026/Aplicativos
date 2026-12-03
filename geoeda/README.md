# GeoEDA

Análise exploratória de dados (EDA) de bancos de sondagem e validação do banco antes da estimativa de recursos. Recebe as tabelas Collar, Survey, Litologia e Assay, faz o desurvey, junta litologia e teores, roda a consistência do banco, compositagem, estatística, extremos, desagrupamento, swath, contatos e variografia, e devolve um parecer (APTO, APTO COM RESSALVAS ou NÃO APTO) com checklist e recomendações para a estimativa.

O mesmo motor de cálculo existe em duas versões que dão os mesmos números:

| Onde | Como abrir |
|---|---|
| Navegador (celular ou PC) | <https://geoaplicativo2026.github.io/Aplicativos/geoeda/> |
| Google Colab | [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/Geoaplicativo2026/Aplicativos/blob/gh-pages/geoeda/notebooks/GeoEDA_Colab.ipynb) |
| Python local | `pip install "geoeda[docx] @ git+https://github.com/Geoaplicativo2026/Aplicativos.git#subdirectory=geoeda/python"` |

No app web os dados não saem do aparelho: os arquivos são lidos e processados no próprio navegador, num Web Worker. O banco de exemplo (178 furos, 10.714 amostras de assay) roda em cerca de 1,5 s num notebook comum.

Para testar sem dados próprios, use o botão "Usar banco de exemplo" ou abra direto <https://geoaplicativo2026.github.io/Aplicativos/geoeda/?exemplo> (quatro tabelas) ou `?exemplo=unica` (tabela única).

## Dados de entrada

O modo principal recebe as quatro tabelas do banco de furos, ligadas pelo código do furo. Cada uma pode vir em CSV ou TXT (separador `,`, `;` ou tabulação, vírgula decimal aceita) ou Excel. Um Excel único com as quatro abas também serve: as abas são reconhecidas pelo nome (Collar/Boca, Survey/Desvio, Lito/Geologia, Assay/Análise/Teor).

| Tabela | Obrigatória | Colunas reconhecidas |
|---|---|---|
| Collar | sim | HOLEID/BHID/FURO; X/EAST/LESTE; Y/NORTH/NORTE; Z/RL/COTA/ELEV; DEPTH/EOH/PROF/MAXDEPTH; AZI/AZIMUTH; DIP/MERGULHO |
| Survey | não | HOLEID; DEPTH/AT/PROF/MD; AZI/AZIMUTH/BRG; DIP/MERGULHO/INCL |
| Litologia | não | HOLEID; FROM/DE; TO/ATE; LITO/LITH/ROCK/CODE |
| Assay | sim | HOLEID; FROM/DE; TO/ATE; teores (FE, SIO2, AL2O3, P, MN, PPC, LOI, TIO2, CAO, MGO e outras colunas numéricas) |

Como os dados são combinados:

- o desurvey é por mínima curvatura, com a posição de cada amostra no centro do intervalo. Azimute em graus a partir do norte; mergulho negativo para baixo (valor positivo também é lido como descendente, porque o app assume furo sempre para baixo);
- furo sem survey usa o azimute e o mergulho do collar e, na falta deles, fica vertical. Isso aparece no checklist;
- cada amostra de assay recebe a litologia com maior sobreposição no intervalo, e amostras com menos de 90% do comprimento nessa litologia são contadas como atravessando contato;
- a tabela litologia → domínio (na tela, ou `domain_map` no Python) agrupa códigos num domínio de estimativa. Código marcado com `-`, e amostra sem litologia (`SEM_LITO`), ficam fora das estatísticas de domínio.

O modo "tabela única" continua disponível para quem já tem as amostras desurveyadas (X, Y, Z do centro do intervalo): HOLEID, X, Y, Z, FROM, TO, DOMINIO e os teores numa só tabela.

Códigos -99, -999, -9999 e similares viram ausente. Negativos pequenos (até -1) e texto do tipo `<0,01` são tratados como abaixo do limite de detecção e trocados por LD/2.

## O que a análise faz

1. Consistência entre as tabelas de furos: furo repetido ou sem coordenada no collar, furos do assay ou da litologia que não existem no collar, furos sem survey, estações de survey inválidas, dogleg acima de 5°/30 m, amostras e survey abaixo da profundidade final, sobreposições e lacunas na litologia, amostras sem litologia ou atravessando contato, bocas de furo coincidentes.
2. Consistência do banco de amostras: duplicatas, FROM >= TO, sobreposições e lacunas por furo, códigos especiais, valores ausentes, limites físicos (Fe até 72,4%, por exemplo), fechamento químico (Fe×1,4297 + SiO2 + Al2O3 + P×2,2914 + Mn×1,2912 + PPC entre 98 e 102%, com quebra por domínio) e coordenadas repetidas.
3. Suporte: distribuição dos comprimentos de amostra, correlação comprimento x teor dentro de cada domínio e compositagem best-fit no comprimento da moda, quebrando nos contatos de domínio, com teste de conservação de metal.
4. Estatística por domínio em três bases: amostras ponderadas por comprimento, compostos sem peso e compostos desagrupados. Histogramas, gráficos de probabilidade, box plots, correlação de Pearson e Spearman.
5. Valores extremos: análise de decis de Parrish (1997) e tabela de efeito do corte em P95, P97,5, P99, P99,5 e P99,9, com perda de metal e queda do CV. O corte só é sugerido para distribuição com assimetria positiva.
6. Desagrupamento por células (estilo DECLUS) por domínio, com curva média x tamanho de célula.
7. Estacionaridade: swath plots em X, Y e Z com média simples e desagrupada, e regressão linear das médias para detectar tendência.
8. Contatos: perfil de teor x distância ao contato ao longo do furo, para cada par de domínios, com classificação abrupto (hard) ou gradacional (soft).
9. Variografia: down-hole, omnidirecional horizontal e quatro direções horizontais, com número de pares por lag. Ajuste preliminar com pepita ancorada no down-hole e uma estrutura esférica.

## Critérios do parecer

| Item | Atenção | Crítico |
|---|---|---|
| Furo do assay ou da litologia fora do collar, furo repetido no collar | | qualquer ocorrência |
| Sobreposição ou FROM >= TO na litologia | | qualquer ocorrência |
| Furo sem survey, dogleg > 5°/30 m, amostra abaixo da profundidade final, amostra sem litologia | qualquer ocorrência | |
| Amostras atravessando contato de litologia | ≥ 5% | |
| FROM >= TO, sobreposição, teor fora do limite físico no assay | | qualquer ocorrência |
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

No app web: relatório HTML autocontido (com a planta dos traços de furo e a tabela litologia → domínio) (abre offline e imprime em PDF), planilha Excel com checklist, estatísticas, cortes, parâmetros de variograma e compostos, CSV de compostos com o peso de desagrupamento, CSV do banco validado e JSON com todos os resultados.

No Python/Colab: `eda.report_html()`, `eda.report_docx()` (Word, títulos em Georgia e tabelas zebradas), `eda.export_excel()`, além das tabelas `eda.checks_table()` e `eda.stats_table()` e das figuras em `geoeda.plots`.

```python
from geoeda import GeoEDA, read_table

eda = GeoEDA.from_tables(
    collar=read_table("collar.csv"), survey=read_table("survey.csv"),
    litho=read_table("litologia.csv"), assay=read_table("assay.csv"),
    domain_map={"HF": "HEMATITA", "IF": "ITABIRITO", "IC": "ITABIRITO", "CG": "CANGA", "FL": "-"},
    primary="FE", config={"composite_length": 2.0, "closure_range": (98, 102)},
).run()
print(eda.summary())
eda.report_docx("EDA_banco.docx")

# tabela única já desurveyada
eda2 = GeoEDA(read_table("amostras.csv"), domain="DOMINIO").run()
```

Nomes de coluna fora do padrão vão em `cols`, por tabela: `cols={"collar": {"depth": "PROF_FINAL"}, "litho": {"litho": "COD_LITO"}}`.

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
│   ├── geoeda/           drillhole, io, qaqc, composite, stats, outliers, decluster, spatial, variogram, core, plots, report
│   │   └── data/         exemplo_collar/survey/litologia/assay.csv e exemplo_qf_sondagem.csv (tabela única)
│   └── tests/
├── notebooks/GeoEDA_Colab.ipynb
└── tests/                comparação JS x Python
```

## Testes e integração contínua

O workflow `.github/workflows/geoeda-ci.yml` roda a cada push: testes do pacote Python (pytest), execução do notebook e comparação do motor JS com o Python no banco de exemplo, nos dois modos de entrada: cerca de 7.200 verificações cobrindo desurvey, junção das tabelas, estatísticas, pesos de desagrupamento, pares e gamas dos variogramas, cortes e o texto de cada item do checklist. Para rodar localmente:

```bash
cd geoeda/python && pip install -e ".[docx,test]" && pytest -q
cd ../.. && python geoeda/tests/dump_reference.py /tmp/ref.json && node geoeda/tests/engine.test.mjs /tmp/ref.json
```

Para abrir o app no próprio computador, sirva a pasta por HTTP (o Web Worker não roda via `file://`): `python -m http.server` na raiz do repositório e acesse `http://localhost:8000/geoeda/`.

## Limites do que está aqui

O GeoEDA valida o banco para estimativa; não substitui o QA/QC analítico (padrões, brancos e duplicatas de laboratório), que precisa de tabelas próprias. O ajuste de variograma é ponto de partida, com uma estrutura só; a modelagem final continua no software de estimativa (Micromine, Leapfrog Edge, Datamine). A sugestão de corte é automática e deve ser conferida no gráfico de probabilidade e no mapa: extremos agrupados no espaço indicam subdomínio, não corte. O desurvey assume furos descendentes; furos de mina subterrânea apontando para cima precisam vir já desurveyados no modo tabela única. O banco de exemplo é sintético, calibrado para minério de ferro do Quadrilátero Ferrífero, e tem erros plantados de propósito, inclusive nas tabelas de furos.

## Referências

- Isaaks, E. H.; Srivastava, R. M. An Introduction to Applied Geostatistics. Oxford University Press, 1989.
- Journel, A. G.; Huijbregts, C. J. Mining Geostatistics. Academic Press, 1978.
- Deutsch, C. V.; Journel, A. G. GSLIB: Geostatistical Software Library and User's Guide. 2. ed. Oxford University Press, 1998.
- Parrish, I. S. Geologist's Gordian knot: to cut or not to cut. Mining Engineering, v. 49, n. 4, p. 45-49, 1997.
- Rossi, M. E.; Deutsch, C. V. Mineral Resource Estimation. Springer, 2014.
- Abzalov, M. Applied Mining Geology. Springer, 2016.
