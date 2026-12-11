"""Fontes falsas: respondem como as APIs reais, mas a partir de dados gerados, sem internet."""
from __future__ import annotations

import re
from datetime import date, timedelta
from urllib.parse import parse_qs, urlparse

import pytest


def dias(inicio: date, fim: date, uteis: bool):
    d = inicio
    while d <= fim:
        if not uteis or d.weekday() < 5:
            yield d
        d += timedelta(days=1)


def meses(inicio: date, fim: date):
    d = inicio.replace(day=1)
    while d <= fim:
        yield d
        d = (d.replace(day=28) + timedelta(days=4)).replace(day=1)


class FonteFalsa:
    """Imita o SGS do Banco Central e a API de agregados do IBGE."""

    IPCA = [0.5, 0.3, -0.1, 0.4, 0.6, 0.2, 0.1, 0.3, 0.5, 0.4, 0.2, 0.6]

    def __init__(self, hoje: date):
        self.hoje = hoje
        self.urls: list[str] = []
        self.dolar_extra = 0.0  # para simular correção de valor pela fonte

    def ipca(self, d: date) -> float:
        return self.IPCA[(d.year * 12 + d.month) % 12]

    def ipca_12m(self, d: date) -> float:
        acum = 1.0
        x = d
        for _ in range(12):
            acum *= 1 + self.ipca(x) / 100
            x = (x.replace(day=1) - timedelta(days=1)).replace(day=1)
        return round((acum - 1) * 100, 2)

    def __call__(self, url: str):
        self.urls.append(url)
        if "ibge" in url:
            serie = {f"{d:%Y%m}": str(round(8 + d.month / 10, 1)) for d in meses(date(2012, 3, 1), self.hoje - timedelta(days=60))}
            serie["201203"] = "..."  # convenção do IBGE para dado indisponível
            return [{"id": "4099", "resultados": [{"series": [{"serie": serie}]}]}]
        codigo = re.search(r"sgs\.(\d+)/", url).group(1)
        q = parse_qs(urlparse(url).query)
        ini = date(*reversed([int(x) for x in q["dataInicial"][0].split("/")]))
        fim = date(*reversed([int(x) for x in q["dataFinal"][0].split("/")]))
        if codigo in ("1", "432") and (fim - ini).days > 3653:
            raise AssertionError("janela maior que 10 anos para série diária")
        fmt = lambda d, v: {"data": d.strftime("%d/%m/%Y"), "valor": str(v)}  # noqa: E731
        if codigo == "432":  # meta Selic: todo dia, inclusive datas futuras (até o próximo Copom)
            return [fmt(d, 10.5 if d.year < 2020 else 13.75) for d in dias(ini, fim + timedelta(days=40), False)]
        if codigo == "1":
            return [fmt(d, round(3 + d.year / 1000 + self.dolar_extra, 4)) for d in dias(ini, min(fim, self.hoje - timedelta(days=1)), True)]
        ultimo = self.hoje - timedelta(days=40)
        if codigo == "433":
            return [fmt(d, self.ipca(d)) for d in meses(ini, min(fim, ultimo))]
        if codigo == "13522":
            return [fmt(d, self.ipca_12m(d)) for d in meses(ini, min(fim, ultimo))]
        raise AssertionError(url)


@pytest.fixture
def hoje():
    return date(2026, 12, 10)


@pytest.fixture
def fonte(hoje):
    return FonteFalsa(hoje)
