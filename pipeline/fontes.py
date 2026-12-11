"""Coleta nas APIs públicas (sem chave). Só biblioteca padrão: urllib + json."""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from typing import Callable

from .config import Serie

# Função que recebe uma URL e devolve o JSON já decodificado. Nos testes é substituída por uma falsa.
Buscar = Callable[[str], object]

USER_AGENT = "painel-economico/1.0 (+https://github.com/ExpeditoZ/painel-economico)"
JANELA_MAX_ANOS = 9  # o BCB aceita no máximo 10 anos por consulta em séries diárias


def buscar_json(url: str, tentativas: int = 4, espera: float = 2.0) -> object:
    """GET com novas tentativas e espera crescente (2s, 4s, 8s) para falhas temporárias."""
    ultimo_erro: Exception | None = None
    for i in range(tentativas):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            ultimo_erro = e
            if e.code == 404:  # o BCB responde 404 quando não há dados no período
                return []
            if 400 <= e.code < 500 and e.code != 429:
                raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            ultimo_erro = e
        if i < tentativas - 1:
            time.sleep(espera * 2**i)
    raise RuntimeError(f"Falha ao buscar {url}: {ultimo_erro}")


def janelas(inicio: date, fim: date, anos: int = JANELA_MAX_ANOS) -> list[tuple[date, date]]:
    """Divide [inicio, fim] em janelas de no máximo `anos` anos, sem sobreposição."""
    out: list[tuple[date, date]] = []
    atual = inicio
    while atual <= fim:
        try:
            limite = atual.replace(year=atual.year + anos) - timedelta(days=1)
        except ValueError:  # 29/02
            limite = atual.replace(year=atual.year + anos, day=28) - timedelta(days=1)
        out.append((atual, min(limite, fim)))
        atual = min(limite, fim) + timedelta(days=1)
    return out


def url_bcb(codigo: str, inicio: date, fim: date) -> str:
    f = lambda d: d.strftime("%d/%m/%Y")  # noqa: E731
    return f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{codigo}/dados?formato=json&dataInicial={f(inicio)}&dataFinal={f(fim)}"


def url_ibge(agregado: str, variavel: str) -> str:
    return f"https://servicodados.ibge.gov.br/api/v3/agregados/{agregado}/periodos/all/variaveis/{variavel}?localidades=N1[all]"


def coletar(serie: Serie, inicio: date, fim: date, buscar: Buscar = buscar_json) -> list[dict]:
    """
    Devolve as respostas brutas da fonte, uma por requisição: [{url, payload}].
    O payload é guardado exatamente como veio (camada bronze).
    """
    if serie.fonte == "bcb":
        return [{"url": u, "payload": buscar(u)} for u in (url_bcb(serie.codigo, a, b) for a, b in janelas(inicio, fim))]
    if serie.fonte == "ibge":
        agregado, variavel = serie.codigo.split("/")
        u = url_ibge(agregado, variavel)  # série curta: sempre busca tudo (o IBGE pode revisar valores)
        return [{"url": u, "payload": buscar(u)}]
    raise ValueError(f"Fonte desconhecida: {serie.fonte}")


def normalizar(serie: Serie, payload: object) -> list[tuple[str, float]]:
    """Converte o payload bruto de cada fonte em [(AAAA-MM-DD, valor)]."""
    linhas: list[tuple[str, float]] = []
    if serie.fonte == "bcb":
        for item in payload or []:  # type: ignore[union-attr]
            d, m, a = item["data"].split("/")
            valor = str(item["valor"]).strip()
            if valor in ("", "-"):
                continue
            linhas.append((f"{a}-{m}-{d}", float(valor)))
    elif serie.fonte == "ibge":
        for var in payload or []:  # type: ignore[union-attr]
            for res in var["resultados"]:
                for s in res["series"]:
                    for periodo, valor in s["serie"].items():
                        if valor in ("...", "-", "..", "X", None, ""):
                            continue  # convenções do IBGE para dado indisponível
                        linhas.append((f"{periodo[:4]}-{periodo[4:6]}-01", float(valor)))
    return linhas
