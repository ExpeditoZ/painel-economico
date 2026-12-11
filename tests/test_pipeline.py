import json
from datetime import date

import duckdb
import pytest

from pipeline import run
from pipeline.config import POR_ID


def q(sql):
    return duckdb.execute(sql).fetchall()


@pytest.fixture
def executado(tmp_path, hoje, fonte):
    r = run.executar(dados=tmp_path, hoje=hoje, buscar=fonte)
    return tmp_path, r


def test_primeira_execucao_carrega_historico_e_passa_na_qualidade(executado):
    dados, r = executado
    ex = r["execucao"]
    assert ex["status"] == "ok", [x for x in r["resultados"] if x.status != "ok"]
    assert ex["series"]["dolar"]["linhas"] > 6000
    assert ex["series"]["dolar"]["requisicoes"] == 3  # 2000–2026 em janelas de 9 anos
    assert ex["qualidade"]["erros"] == 0


def test_selic_futura_e_descartada(executado, hoje):
    dados, _ = executado
    (maior,) = q(f"SELECT max(data) FROM '{(dados / 'silver/selic_meta.parquet').as_posix()}'")[0]
    assert maior == hoje


def test_bronze_guarda_resposta_original(executado):
    dados, _ = executado
    linhas = (dados / "bronze/dolar/2026-12.jsonl").read_text(encoding="utf-8").splitlines()
    reg = json.loads(linhas[0])
    assert reg["url"].startswith("https://api.bcb.gov.br/") and isinstance(reg["payload"], list)
    assert reg["payload"][0].keys() == {"data", "valor"}


def test_segunda_execucao_e_incremental_e_idempotente(executado, hoje, fonte):
    dados, r1 = executado
    fonte.urls.clear()
    r2 = run.executar(dados=dados, hoje=hoje, buscar=fonte)
    assert r2["execucao"]["series"]["dolar"]["requisicoes"] == 1  # só a janela recente
    assert "dataInicial=24/11/2026" in [u for u in fonte.urls if "sgs.1/" in u][0]  # último dado (09/12) menos 15 dias de sobreposição
    for sid in ("dolar", "selic_meta", "ipca_mes"):
        assert r2["execucao"]["series"][sid]["linhas"] == r1["execucao"]["series"][sid]["linhas"]
        assert r2["execucao"]["series"][sid]["novas"] == 0
    assert len(json.loads((dados / "meta/execucoes.json").read_text(encoding="utf-8"))) == 2


def test_correcao_da_fonte_prevalece(executado, hoje, fonte):
    dados, _ = executado
    fonte.dolar_extra = 1.0  # a fonte "corrige" os valores recentes
    run.executar(dados=dados, hoje=hoje, buscar=fonte)
    arq = (dados / "silver/dolar.parquet").as_posix()
    (recente,) = q(f"SELECT valor FROM '{arq}' WHERE data = DATE '2026-12-09'")[0]
    (antigo,) = q(f"SELECT valor FROM '{arq}' WHERE data = DATE '2026-01-05'")[0]
    assert recente == pytest.approx(3 + 2.026 + 1)
    assert antigo == pytest.approx(3 + 2.026)


def test_reprocessar_sem_coletar_gera_o_mesmo_resultado(executado, hoje):
    dados, r1 = executado
    antes = (dados / "gold/mensal.json").read_text(encoding="utf-8")
    r2 = run.executar(dados=dados, hoje=hoje, buscar=lambda u: pytest.fail("não deveria coletar"), coletar_dados=False)
    assert r2["execucao"]["modo"] == "reprocessamento"
    assert (dados / "gold/mensal.json").read_text(encoding="utf-8") == antes


def test_gold_mensal_calcula_derivados(executado):
    dados, _ = executado
    arq = (dados / "gold/mensal.parquet").as_posix()
    linhas = q(f"SELECT mes, ipca_mes, ipca_indice, ipca_12m, ipca_12m_calculado, selic_meta_media, juro_real FROM '{arq}' WHERE mes = DATE '2026-06-01'")
    mes, ipca, indice, oficial, calculado, selic, juro = linhas[0]
    assert abs(oficial - calculado) <= 0.02
    assert juro == pytest.approx(((1 + selic / 100) / (1 + oficial / 100) - 1) * 100, abs=1e-3)
    (indice_maio,) = q(f"SELECT ipca_indice FROM '{arq}' WHERE mes = DATE '2026-05-01'")[0]
    assert indice == pytest.approx(indice_maio * (1 + ipca / 100), rel=1e-6)


def test_gold_diario_tem_selic_vigente_em_todo_dia_util(executado):
    dados, _ = executado
    arq = (dados / "gold/diario.parquet").as_posix()
    assert q(f"SELECT count(*) FROM '{arq}' WHERE selic_meta IS NULL")[0][0] == 0
    assert q(f"SELECT count(*) FROM '{arq}' WHERE dayofweek(data) IN (0, 6)")[0][0] == 0


def test_json_colunar_para_o_site(executado):
    dados, _ = executado
    mensal = json.loads((dados / "gold/mensal.json").read_text(encoding="utf-8"))
    assert {"mes", "ipca_mes", "dolar_medio", "juro_real"} <= mensal.keys()
    assert len(set(len(v) for v in mensal.values())) == 1
    catalogo = json.loads((dados / "meta/catalogo.json").read_text(encoding="utf-8"))
    assert {s["id"] for s in catalogo["series"]} == set(POR_ID)
    assert "juro_real" in catalogo["tabelas"]["mensal"]["colunas"]
