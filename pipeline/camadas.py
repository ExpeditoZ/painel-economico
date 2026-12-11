"""
Camadas do pipeline (arquitetura medalhão):

- bronze: respostas das APIs exatamente como vieram, só acrescentadas (nunca editadas);
- silver: uma tabela limpa por série (data, valor), sem duplicatas, reconstruída do bronze;
- gold:   tabelas prontas para consumo (diário e mensal), com indicadores derivados.

Silver e gold são sempre recalculadas a partir do bronze: o resultado é o mesmo
não importa quantas vezes o pipeline rode (idempotente) e dá para reprocessar tudo.
"""
from __future__ import annotations

import json
from datetime import date, datetime, timezone
from pathlib import Path

import duckdb

from .config import SERIES, Serie
from .fontes import normalizar


# ---------------------------------------------------------------- bronze
def gravar_bronze(dados: Path, serie: Serie, respostas: list[dict], agora: datetime) -> int:
    """Acrescenta as respostas brutas em data/bronze/<serie>/<AAAA-MM>.jsonl. Devolve quantos registros vieram."""
    pasta = dados / "bronze" / serie.id
    pasta.mkdir(parents=True, exist_ok=True)
    total = 0
    with open(pasta / f"{agora:%Y-%m}.jsonl", "a", encoding="utf-8") as f:
        for r in respostas:
            n = len(normalizar(serie, r["payload"]))
            total += n
            linha = {"ingerido_em": agora.isoformat(), "serie": serie.id, "url": r["url"], "registros": n, "payload": r["payload"]}
            f.write(json.dumps(linha, ensure_ascii=False, separators=(",", ":")) + "\n")
    return total


def ler_bronze(dados: Path, serie: Serie) -> list[tuple[str, float, str]]:
    """Todas as linhas já normalizadas, na ordem em que foram gravadas: (data, valor, ingerido_em)."""
    out: list[tuple[str, float, str]] = []
    pasta = dados / "bronze" / serie.id
    for arq in sorted(pasta.glob("*.jsonl")) if pasta.exists() else []:
        for linha in arq.read_text(encoding="utf-8").splitlines():
            if not linha.strip():
                continue
            reg = json.loads(linha)
            out.extend((d, v, reg["ingerido_em"]) for d, v in normalizar(serie, reg["payload"]))
    return out


# ---------------------------------------------------------------- silver
def construir_silver(dados: Path, serie: Serie, hoje: date) -> int:
    """
    Deduplica por data mantendo a coleta mais recente (se a fonte corrigir um valor,
    vale o novo) e descarta datas futuras (a meta Selic vem preenchida até a próxima
    reunião do Copom). Grava data/silver/<serie>.parquet e devolve o número de linhas.
    """
    linhas = ler_bronze(dados, serie)
    (dados / "silver").mkdir(parents=True, exist_ok=True)
    destino = dados / "silver" / f"{serie.id}.parquet"
    con = duckdb.connect()
    # Inserção em bloco (listas -> unnest): muito mais rápida que inserir linha a linha.
    # `ordem` é a posição no bronze: desempata coletas gravadas no mesmo segundo (vale a última gravada).
    datas, valores, ingeridos = (list(c) for c in zip(*linhas)) if linhas else ([], [], [])
    con.execute(
        """CREATE TABLE bruto AS SELECT unnest($d::VARCHAR[])::DATE AS data, unnest($v::DOUBLE[]) AS valor,
                  unnest($i::VARCHAR[])::TIMESTAMPTZ AS ingerido_em, unnest(range(len($d::VARCHAR[]))) AS ordem""",
        {"d": datas, "v": valores, "i": ingeridos},
    )
    con.execute(
        f"""
        COPY (
            SELECT data, valor, ingerido_em
            FROM bruto
            WHERE data <= DATE '{hoje.isoformat()}' AND data >= DATE '{serie.inicio}'
            QUALIFY row_number() OVER (PARTITION BY data ORDER BY ingerido_em DESC, ordem DESC) = 1
            ORDER BY data
        ) TO '{destino.as_posix()}' (FORMAT parquet, COMPRESSION zstd)
        """
    )
    n = con.execute(f"SELECT count(*) FROM '{destino.as_posix()}'").fetchone()[0]
    con.close()
    return n


def ultima_data(dados: Path, serie: Serie) -> date | None:
    arq = dados / "silver" / f"{serie.id}.parquet"
    if not arq.exists():
        return None
    r = duckdb.execute(f"SELECT max(data) FROM '{arq.as_posix()}'").fetchone()
    return r[0] if r else None


# ---------------------------------------------------------------- gold
def silver(dados: Path, sid: str) -> str:
    return f"'{(dados / 'silver' / f'{sid}.parquet').as_posix()}'"


def construir_gold(dados: Path) -> dict[str, int]:
    gold = dados / "gold"
    gold.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    for s in SERIES:
        con.execute(f"CREATE VIEW {s.id} AS SELECT data, valor FROM {silver(dados, s.id)}")

    # Diário: dias úteis com cotação do dólar, e a meta Selic vigente em cada dia.
    con.execute(
        """
        CREATE TABLE diario AS
        SELECT d.data, s.valor AS selic_meta, d.valor AS dolar
        FROM dolar d
        ASOF LEFT JOIN selic_meta s ON s.data <= d.data
        ORDER BY d.data
        """
    )

    # Mensal: uma linha por mês, todos os indicadores lado a lado + derivados.
    con.execute(
        """
        CREATE TABLE mensal AS
        WITH
          meses AS (
            SELECT DISTINCT date_trunc('month', data)::DATE AS mes FROM ipca_mes
            UNION SELECT DISTINCT date_trunc('month', data)::DATE FROM dolar
          ),
          selic AS (SELECT date_trunc('month', data)::DATE mes, avg(valor) media, arg_max(valor, data) fim FROM selic_meta GROUP BY 1),
          usd   AS (SELECT date_trunc('month', data)::DATE mes, avg(valor) media, arg_max(valor, data) fim FROM dolar GROUP BY 1),
          base AS (
            SELECT
              m.mes,
              round(selic.media, 4) AS selic_meta_media,
              selic.fim AS selic_meta_fim,
              round(usd.media, 4) AS dolar_medio,
              usd.fim AS dolar_fim,
              ipca_mes.valor AS ipca_mes,
              ipca_12m.valor AS ipca_12m,
              desemprego.valor AS desemprego
            FROM meses m
            LEFT JOIN selic ON selic.mes = m.mes
            LEFT JOIN usd ON usd.mes = m.mes
            LEFT JOIN ipca_mes ON ipca_mes.data = m.mes
            LEFT JOIN ipca_12m ON ipca_12m.data = m.mes
            LEFT JOIN desemprego ON desemprego.data = m.mes
          )
        SELECT
          *,
          -- Número-índice do IPCA (base 100 = mês anterior ao início da série, dez/1999): permite corrigir valores entre quaisquer meses.
          CASE WHEN ipca_mes IS NOT NULL THEN round(100 * exp(sum(ln(1 + ipca_mes / 100)) OVER w_acum), 6) END AS ipca_indice,
          -- IPCA 12 meses recalculado a partir do mensal: usado na checagem de consistência com a série oficial.
          CASE WHEN count(ipca_mes) OVER w_12 = 12
               THEN round((exp(sum(ln(1 + ipca_mes / 100)) OVER w_12) - 1) * 100, 4) END AS ipca_12m_calculado,
          -- Juro real aproximado (equação de Fisher): Selic média do mês descontada da inflação de 12 meses.
          CASE WHEN selic_meta_media IS NOT NULL AND ipca_12m IS NOT NULL
               THEN round(((1 + selic_meta_media / 100) / (1 + ipca_12m / 100) - 1) * 100, 4) END AS juro_real
        FROM base
        WINDOW w_acum AS (ORDER BY mes ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW),
               w_12 AS (ORDER BY mes ROWS BETWEEN 11 PRECEDING AND CURRENT ROW)
        ORDER BY mes
        """
    )

    contagem: dict[str, int] = {}
    for tabela in ("diario", "mensal"):
        con.execute(f"COPY {tabela} TO '{(gold / f'{tabela}.parquet').as_posix()}' (FORMAT parquet, COMPRESSION zstd)")
        contagem[tabela] = con.execute(f"SELECT count(*) FROM {tabela}").fetchone()[0]

    # JSON compacto (colunas) para os gráficos carregarem rápido, sem esperar o DuckDB no navegador.
    for tabela in ("diario", "mensal"):
        cols = [c[0] for c in con.execute(f"DESCRIBE {tabela}").fetchall()]
        linhas = con.execute(f"SELECT * FROM {tabela}").fetchall()
        colunar = {c: [_json(l[i]) for l in linhas] for i, c in enumerate(cols)}
        (gold / f"{tabela}.json").write_text(json.dumps(colunar, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    con.close()
    return contagem


def _json(v: object) -> object:
    if isinstance(v, (date, datetime)):
        return v.isoformat()[:10]
    return v


def agora_utc() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)
