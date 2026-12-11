"""
Verificações de qualidade. "erro" bloqueia a publicação (o workflow não grava
nem publica dados ruins); "aviso" aparece no site mas não bloqueia.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path

import duckdb

from .config import SERIES, Serie


@dataclass
class Resultado:
    verificacao: str
    alvo: str
    status: str  # "ok" | "aviso" | "erro"
    detalhe: str

    def dict(self) -> dict:
        return asdict(self)


def _arq(dados: Path, camada: str, nome: str) -> str:
    return f"'{(dados / camada / f'{nome}.parquet').as_posix()}'"


def verificar_serie(dados: Path, s: Serie, hoje: date) -> list[Resultado]:
    q = lambda sql: duckdb.execute(sql.replace("{t}", _arq(dados, "silver", s.id))).fetchone()  # noqa: E731
    r: list[Resultado] = []
    n, nulos, dup, futuras, minv, maxv, ultima = q(
        """SELECT count(*), count(*) - count(valor), count(*) - count(DISTINCT data),
                  count(*) FILTER (WHERE data > current_date + 1), min(valor), max(valor), max(data) FROM {t}"""
    )
    r.append(Resultado("não vazia", s.id, "ok" if n > 0 else "erro", f"{n} linhas"))
    r.append(Resultado("sem valores nulos", s.id, "ok" if nulos == 0 else "erro", f"{nulos} nulos"))
    r.append(Resultado("datas únicas", s.id, "ok" if dup == 0 else "erro", f"{dup} duplicadas"))
    r.append(Resultado("sem datas futuras", s.id, "ok" if futuras == 0 else "erro", f"{futuras} futuras"))
    lo, hi = s.faixa
    dentro = n == 0 or (minv >= lo and maxv <= hi)
    r.append(Resultado("valores na faixa esperada", s.id, "ok" if dentro else "erro", f"mín {minv} · máx {maxv} (aceito {lo} a {hi})"))
    if s.periodicidade == "mensal" and n > 0:
        (buracos,) = q(
            """SELECT count(*) FROM (SELECT data, lag(data) OVER (ORDER BY data) ant FROM {t})
               WHERE ant IS NOT NULL AND date_diff('month', ant, data) <> 1"""
        )
        r.append(Resultado("sem meses faltando", s.id, "ok" if buracos == 0 else "erro", f"{buracos} saltos na sequência"))
    if ultima is not None:
        atraso = (hoje - ultima).days
        r.append(Resultado("dado recente", s.id, "ok" if atraso <= s.frescor_dias else "aviso", f"último dado em {ultima} ({atraso} dias; limite {s.frescor_dias})"))
    return r


def verificar_gold(dados: Path) -> list[Resultado]:
    mensal = _arq(dados, "gold", "mensal")
    r: list[Resultado] = []
    # Reconciliação: o IPCA 12 meses oficial (série 13522) deve bater com o acumulado calculado do mensal (433).
    n, maior = duckdb.execute(
        f"""SELECT count(*), coalesce(max(abs(ipca_12m - ipca_12m_calculado)), 0)
            FROM {mensal} WHERE ipca_12m IS NOT NULL AND ipca_12m_calculado IS NOT NULL"""
    ).fetchone()
    ok = n > 0 and maior <= 0.02
    r.append(Resultado("IPCA 12m oficial = acumulado do mensal", "mensal", "ok" if ok else "erro", f"{n} meses comparados · maior diferença {maior:.4f} p.p. (tolerância 0,02)"))
    (dup,) = duckdb.execute(f"SELECT count(*) - count(DISTINCT mes) FROM {mensal}").fetchone()
    r.append(Resultado("um registro por mês", "mensal", "ok" if dup == 0 else "erro", f"{dup} duplicados"))
    diario = _arq(dados, "gold", "diario")
    (sem_selic,) = duckdb.execute(f"SELECT count(*) FROM {diario} WHERE selic_meta IS NULL").fetchone()
    r.append(Resultado("todo dia útil tem Selic vigente", "diario", "ok" if sem_selic == 0 else "erro", f"{sem_selic} dias sem Selic"))
    return r


def verificar_tudo(dados: Path, hoje: date) -> list[Resultado]:
    out: list[Resultado] = []
    for s in SERIES:
        out.extend(verificar_serie(dados, s, hoje))
    out.extend(verificar_gold(dados))
    return out
