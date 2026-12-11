"""
Executa o pipeline: coleta incremental -> bronze -> silver -> gold -> qualidade -> metadados.

Uso:
    python -m pipeline.run              # coleta incremental (o que roda todo dia)
    python -m pipeline.run --reprocessar  # não coleta; recalcula silver e gold a partir do bronze
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import date, timedelta
from pathlib import Path

import duckdb

from . import camadas, qualidade
from .config import DADOS, SERIES
from .fontes import Buscar, buscar_json, coletar

# Recoleta um pedaço já conhecido para pegar correções tardias da fonte.
SOBREPOSICAO = {"diaria": timedelta(days=15), "mensal": timedelta(days=100)}
MAX_EXECUCOES = 200


def executar(dados: Path = DADOS, hoje: date | None = None, buscar: Buscar = buscar_json, coletar_dados: bool = True) -> dict:
    hoje = hoje or date.today()
    agora = camadas.agora_utc()
    t0 = time.monotonic()
    resumo: dict[str, dict] = {}

    for s in SERIES:
        antes = camadas.ultima_data(dados, s)
        linhas_antes = _linhas(dados, s.id)
        info = {"requisicoes": 0, "registros_recebidos": 0}
        if coletar_dados:
            inicio = date.fromisoformat(s.inicio) if antes is None else max(date.fromisoformat(s.inicio), antes - SOBREPOSICAO[s.periodicidade])
            respostas = coletar(s, inicio, hoje, buscar)
            info["requisicoes"] = len(respostas)
            info["registros_recebidos"] = camadas.gravar_bronze(dados, s, respostas, agora)
            info["desde"] = inicio.isoformat()
        total = camadas.construir_silver(dados, s, hoje)
        info.update(linhas=total, novas=total - linhas_antes, ultima=str(camadas.ultima_data(dados, s)))
        resumo[s.id] = info

    gold = camadas.construir_gold(dados)
    resultados = qualidade.verificar_tudo(dados, hoje)
    erros = [r for r in resultados if r.status == "erro"]
    avisos = [r for r in resultados if r.status == "aviso"]
    execucao = {
        "inicio": agora.isoformat(),
        "duracao_s": round(time.monotonic() - t0, 2),
        "modo": "coleta" if coletar_dados else "reprocessamento",
        "status": "erro" if erros else ("aviso" if avisos else "ok"),
        "series": resumo,
        "gold": gold,
        "qualidade": {"ok": sum(r.status == "ok" for r in resultados), "avisos": len(avisos), "erros": len(erros)},
    }
    _gravar_meta(dados, execucao, resultados, gold)
    return {"execucao": execucao, "resultados": resultados}


def _linhas(dados: Path, sid: str) -> int:
    arq = dados / "silver" / f"{sid}.parquet"
    return duckdb.execute(f"SELECT count(*) FROM '{arq.as_posix()}'").fetchone()[0] if arq.exists() else 0


COLUNAS = {
    "diario": {
        "data": "Dia útil com cotação do dólar",
        "selic_meta": "Meta da Selic vigente no dia (% ao ano)",
        "dolar": "Dólar comercial, venda (R$ por US$)",
    },
    "mensal": {
        "mes": "Primeiro dia do mês",
        "selic_meta_media": "Média diária da meta Selic no mês (% ao ano)",
        "selic_meta_fim": "Meta Selic no último dia do mês (% ao ano)",
        "dolar_medio": "Média do dólar nos dias úteis do mês (R$)",
        "dolar_fim": "Dólar no último dia útil do mês (R$)",
        "ipca_mes": "IPCA, variação no mês (%)",
        "ipca_12m": "IPCA acumulado em 12 meses, série oficial (%)",
        "desemprego": "Taxa de desocupação, trimestre móvel terminado no mês (%)",
        "ipca_indice": "Número-índice do IPCA (base 100 = dez/1999), para corrigir valores",
        "ipca_12m_calculado": "IPCA 12 meses recalculado do mensal (checagem)",
        "juro_real": "Juro real aproximado: Selic média descontada do IPCA 12m (%)",
    },
}


def _gravar_meta(dados: Path, execucao: dict, resultados: list, gold: dict) -> None:
    meta = dados / "meta"
    meta.mkdir(parents=True, exist_ok=True)
    arq_exec = meta / "execucoes.json"
    historico = json.loads(arq_exec.read_text(encoding="utf-8")) if arq_exec.exists() else []
    historico = ([execucao] + historico)[:MAX_EXECUCOES]
    arq_exec.write_text(json.dumps(historico, ensure_ascii=False, indent=1), encoding="utf-8")

    series = []
    for s in SERIES:
        arq = dados / "silver" / f"{s.id}.parquet"
        n, primeira, ultima = duckdb.execute(f"SELECT count(*), min(data), max(data) FROM '{arq.as_posix()}'").fetchone()
        series.append(
            {"id": s.id, "nome": s.nome, "unidade": s.unidade, "periodicidade": s.periodicidade, "fonte": "Banco Central (SGS)" if s.fonte == "bcb" else "IBGE (SIDRA)",
             "codigo": s.codigo, "url_fonte": s.url_fonte, "linhas": n, "primeira": str(primeira), "ultima": str(ultima)}
        )
    catalogo = {
        "atualizado_em": execucao["inicio"],
        "series": series,
        "tabelas": {t: {"linhas": gold[t], "colunas": COLUNAS[t]} for t in gold},
        "qualidade": [r.dict() for r in resultados],
    }
    (meta / "catalogo.json").write_text(json.dumps(catalogo, ensure_ascii=False, indent=1), encoding="utf-8")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # acentos no terminal do Windows
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--reprocessar", action="store_true", help="recalcula silver e gold sem coletar")
    args = p.parse_args()
    r = executar(coletar_dados=not args.reprocessar)
    ex = r["execucao"]
    for sid, info in ex["series"].items():
        print(f"{sid:12} {info['linhas']:6} linhas  (+{info['novas']})  último: {info['ultima']}")
    for res in r["resultados"]:
        if res.status != "ok":
            print(f"[{res.status.upper()}] {res.verificacao} · {res.alvo}: {res.detalhe}")
    q = ex["qualidade"]
    print(f"Qualidade: {q['ok']} ok, {q['avisos']} avisos, {q['erros']} erros · {ex['duracao_s']}s")
    return 1 if ex["status"] == "erro" else 0


if __name__ == "__main__":
    sys.exit(main())
