from datetime import date

import duckdb

from pipeline import qualidade, run
from pipeline.config import POR_ID


def grava_silver(dados, sid, linhas):
    (dados / "silver").mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute("CREATE TABLE t (data DATE, valor DOUBLE)")
    con.executemany("INSERT INTO t VALUES (?, ?)", linhas)
    con.execute(f"COPY t TO '{(dados / 'silver' / f'{sid}.parquet').as_posix()}' (FORMAT parquet)")


def status(resultados, nome):
    return next(r.status for r in resultados if r.verificacao == nome)


def test_detecta_duplicadas_nulos_faixa_e_buracos(tmp_path):
    grava_silver(tmp_path, "ipca_mes", [("2026-01-01", 0.5), ("2026-01-01", 0.6), ("2026-02-01", None), ("2026-05-01", 99.0)])
    r = qualidade.verificar_serie(tmp_path, POR_ID["ipca_mes"], date(2026, 6, 1))
    assert status(r, "datas únicas") == "erro"
    assert status(r, "sem valores nulos") == "erro"
    assert status(r, "valores na faixa esperada") == "erro"
    assert status(r, "sem meses faltando") == "erro"


def test_dado_atrasado_e_aviso_e_nao_erro(tmp_path):
    grava_silver(tmp_path, "dolar", [("2026-11-01", 5.5)])
    r = qualidade.verificar_serie(tmp_path, POR_ID["dolar"], date(2026, 12, 10))
    assert status(r, "dado recente") == "aviso"
    assert status(r, "valores na faixa esperada") == "ok"


def test_fonte_mandando_dado_inconsistente_bloqueia_a_publicacao(tmp_path, hoje, fonte):
    run.executar(dados=tmp_path, hoje=hoje, buscar=fonte)

    # A fonte passa a mandar um IPCA 12 meses que não bate com o mensal.
    def fonte_ruim(url):
        if "sgs.13522/" in url:
            return [{"data": f"01/{m:02d}/2026", "valor": "50.0"} for m in range(1, 11)]
        return fonte(url)

    r = run.executar(dados=tmp_path, hoje=hoje, buscar=fonte_ruim)
    assert r["execucao"]["status"] == "erro"
    falhas = {x.verificacao for x in r["resultados"] if x.status == "erro"}
    assert "IPCA 12m oficial = acumulado do mensal" in falhas
