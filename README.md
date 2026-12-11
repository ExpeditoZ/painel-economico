# Painel econômico do Brasil

**Pipeline de dados aberto** que coleta todo dia Selic, IPCA, dólar e desemprego nas APIs públicas do Banco Central e do IBGE, organiza em camadas (bronze → silver → gold), valida a qualidade e publica um site onde qualquer pessoa vê os gráficos e **consulta os dados com SQL no navegador**.

**Site:** https://expeditoz.github.io/painel-economico/

Custo zero: roda inteiro no GitHub Actions e no GitHub Pages. Sem servidor, sem banco de dados, sem chave de API.

![Painel](docs/painel.png)

## Arquitetura

```mermaid
flowchart LR
    subgraph Fontes["Fontes públicas (sem chave)"]
        BCB["Banco Central<br/>API SGS<br/>Selic · IPCA · dólar"]
        IBGE["IBGE<br/>API de agregados<br/>desemprego (PNAD)"]
    end

    subgraph Actions["GitHub Actions · todo dia 19h"]
        ING["Ingestão (Python)<br/>incremental + novas tentativas<br/>janelas de 9 anos"]
        BR[("Bronze<br/>JSONL<br/>resposta original")]
        SI[("Silver<br/>Parquet por série<br/>tipado, sem duplicatas")]
        GO[("Gold<br/>Parquet + JSON<br/>diário e mensal")]
        QA{"Qualidade<br/>36 verificações"}
    end

    subgraph Pages["GitHub Pages"]
        SITE["Site React<br/>gráficos · correção pelo IPCA"]
        SQL["DuckDB WebAssembly<br/>SQL no navegador"]
    end

    BCB --> ING
    IBGE --> ING
    ING --> BR --> SI --> GO --> QA
    QA -- "tudo ok: commit dos dados + deploy" --> SITE
    QA -. "erro: nada é gravado nem publicado" .-> X(("✕"))
    GO --> SQL
```

### As camadas

| Camada | Onde | O que tem | Regra |
|---|---|---|---|
| **Bronze** | `data/bronze/<serie>/<AAAA-MM>.jsonl` | A resposta de cada requisição, exatamente como veio, com URL e horário da coleta | Só acrescenta. Nunca edita. É a fonte da verdade para reprocessar. |
| **Silver** | `data/silver/<serie>.parquet` | Uma tabela `(data, valor)` por série | Reconstruída do bronze a cada execução. Uma linha por data; se a fonte corrigir um valor, vale a coleta mais recente. Descarta datas futuras. |
| **Gold** | `data/gold/{diario,mensal}.parquet` | Tabelas prontas para análise | `diario`: dólar e a Selic vigente em cada dia útil (ASOF JOIN). `mensal`: todos os indicadores lado a lado, mais número-índice do IPCA e juro real. |
| **Meta** | `data/meta/` | Catálogo das séries, resultado da qualidade e histórico das execuções | Lido pelo site para mostrar a última atualização e as verificações. |

### Decisões de projeto

- **Incremental com sobreposição.** Cada execução busca só a partir do último dado que já tem, menos 15 dias (séries diárias) ou 100 dias (mensais). Essa margem pega correções tardias da fonte sem baixar o histórico todo.
- **Idempotente.** Silver e gold são sempre recalculadas do bronze, então rodar duas vezes dá o mesmo resultado. `python -m pipeline.run --reprocessar` recria tudo sem acessar a internet.
- **Limites da fonte respeitados.** O Banco Central aceita no máximo 10 anos por consulta em séries diárias; a carga inicial divide 2000–hoje em janelas de 9 anos.
- **Datas futuras.** A meta Selic vem preenchida até a próxima reunião do Copom. A silver corta tudo depois de hoje.
- **Falhas temporárias.** Novas tentativas com espera crescente (2 s, 4 s, 8 s) para erro de rede, 429 e 5xx.
- **Qualidade bloqueia a publicação.** Se uma verificação falhar, o script sai com erro e o workflow não grava nem publica os dados.
- **Consumo sem servidor.** O site lê JSON compacto para os gráficos (carrega rápido) e, só quando o visitante abre o console, baixa o DuckDB em WebAssembly, que consulta os Parquet direto do GitHub Pages.

### Verificações de qualidade

Por série: não vazia, sem nulos, datas únicas, sem datas futuras, valores dentro de uma faixa plausível, sem meses faltando (mensais) e frescor do último dado (atrasado gera **aviso**, não erro).

Entre séries:
- **Reconciliação do IPCA:** o acumulado de 12 meses oficial (série 13522) tem de bater, com tolerância de 0,02 p.p., com o acumulado que o pipeline calcula a partir da variação mensal (série 433). Se a fonte mandar dado inconsistente, a publicação para.
- Uma linha por mês na tabela mensal; todo dia útil com Selic vigente.

## O site

![Gráficos](docs/graficos.png)

- **Resumo:** valor mais recente de cada indicador e a variação em 12 meses.
- **Gráficos** em SVG feitos à mão: uma série por gráfico, sem eixo duplo, tooltip com data e valor, filtro de 5 anos, 10 anos ou desde 2000.
- **Correção pelo IPCA:** quanto um valor de um mês vale em outro, usando o número-índice que o pipeline calcula.
- **Console SQL** com exemplos (inflação por ano, ciclos da Selic, maiores altas do dólar).
- **Transparência do pipeline:** arquitetura, últimas execuções, resultado de cada verificação e dicionário de dados.

![SQL no navegador](docs/sql.png)

![Pipeline](docs/pipeline.png)

## Rodando localmente

Requisitos: Python 3.12 e Node 22.

```bash
pip install -r requirements.txt
python -m pipeline.run          # coleta incremental (a primeira vez baixa o histórico, ~40 s)
python -m pytest                # 18 testes, sem internet (fontes falsas)

npm install
npm run dev                     # site em http://localhost:5173/painel-economico/
npm run build && npx playwright test   # testes de ponta a ponta (desktop e celular)
```

Para adicionar um indicador, basta incluir uma entrada em [`pipeline/config.py`](pipeline/config.py) com o código da série.

## Automação

O workflow [`pipeline.yml`](.github/workflows/pipeline.yml) tem três jobs:

1. **Testes do pipeline** (pytest), em toda execução.
2. **Coleta, transformação e qualidade**, no agendamento diário ou manualmente (com opção de só reprocessar). Se os dados mudaram, faz commit em `data/`.
3. **Build, testes E2E e publicação** no GitHub Pages, só se os anteriores passarem.

Cada execução fica registrada na aba [Actions](https://github.com/ExpeditoZ/painel-economico/actions) e no histórico mostrado no site.

> O GitHub pode desativar workflows agendados em repositórios sem atividade por 60 dias. Os commits diários de dados mantêm o repositório ativo; se mesmo assim acontecer, basta reativar em **Actions → Pipeline e site → Enable workflow**.

## Estrutura

```
pipeline/
  config.py      catálogo das séries (fonte, código, faixa válida, frescor)
  fontes.py      coleta HTTP com novas tentativas e normalização de cada API
  camadas.py     bronze, silver e gold (DuckDB + Parquet)
  qualidade.py   verificações
  run.py         orquestração, metadados e CLI
tests/           pytest com fontes falsas que imitam as APIs
site/            React + TypeScript (Vite)
e2e/             Playwright
data/            dados versionados (bronze, silver, gold, meta)
```

## Stack

Python 3.12 (biblioteca padrão + DuckDB) · Parquet · pytest · GitHub Actions · React 19 · TypeScript · Vite · DuckDB-WASM · Playwright · GitHub Pages

## Fontes e aviso

Dados do [Banco Central do Brasil (SGS)](https://dadosabertos.bcb.gov.br/) e do [IBGE (SIDRA)](https://sidra.ibge.gov.br/), publicados como dados abertos. Projeto de portfólio, sem relação com essas instituições. Os números são apresentados como vêm das fontes; o juro real é uma aproximação calculada pelo pipeline.

## Licença

MIT.
