from datetime import date

from pipeline.config import POR_ID
from pipeline.fontes import janelas, normalizar, url_bcb


def test_janelas_respeitam_limite_e_cobrem_o_periodo():
    js = janelas(date(2000, 1, 1), date(2026, 12, 10))
    assert js[0][0] == date(2000, 1, 1) and js[-1][1] == date(2026, 12, 10)
    for (a, b), (c, _) in zip(js, js[1:]):
        assert (c - b).days == 1  # sem buraco nem sobreposição
    assert all((b - a).days < 3653 for a, b in js)


def test_janela_unica_quando_periodo_curto():
    assert janelas(date(2026, 12, 1), date(2026, 12, 10)) == [(date(2026, 12, 1), date(2026, 12, 10))]


def test_janela_comecando_em_29_de_fevereiro():
    js = janelas(date(2004, 2, 29), date(2020, 1, 1))
    assert js[0][1] == date(2013, 2, 27)


def test_url_do_bcb_usa_formato_brasileiro():
    assert url_bcb("432", date(2026, 1, 2), date(2026, 3, 4)).endswith("sgs.432/dados?formato=json&dataInicial=02/01/2026&dataFinal=04/03/2026")


def test_normaliza_bcb_e_ignora_vazios():
    payload = [{"data": "31/12/2025", "valor": "5.1234"}, {"data": "01/01/2026", "valor": ""}]
    assert normalizar(POR_ID["dolar"], payload) == [("2025-12-31", 5.1234)]


def test_normaliza_ibge_e_ignora_convencoes_de_dado_indisponivel():
    payload = [{"resultados": [{"series": [{"serie": {"202609": "5.2", "202610": "...", "202611": "-"}}]}]}]
    assert normalizar(POR_ID["desemprego"], payload) == [("2026-09-01", 5.2)]
