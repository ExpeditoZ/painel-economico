"""Catálogo das séries coletadas. Adicionar um indicador novo = adicionar uma entrada aqui."""
from dataclasses import dataclass
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / "data"


@dataclass(frozen=True)
class Serie:
    id: str
    nome: str
    unidade: str
    periodicidade: str  # "diaria" | "mensal"
    fonte: str  # "bcb" | "ibge"
    codigo: str  # código SGS (BCB) ou "agregado/variavel" (IBGE)
    url_fonte: str
    faixa: tuple[float, float]  # valores fora disso indicam dado corrompido
    frescor_dias: int  # mais velho que isso gera aviso
    inicio: str = "2000-01-01"

    @property
    def diaria(self) -> bool:
        return self.periodicidade == "diaria"


SERIES: list[Serie] = [
    Serie(
        id="selic_meta",
        nome="Meta da taxa Selic",
        unidade="% ao ano",
        periodicidade="diaria",
        fonte="bcb",
        codigo="432",
        url_fonte="https://www3.bcb.gov.br/sgspub/ (série 432)",
        faixa=(0.0, 50.0),
        frescor_dias=10,
    ),
    Serie(
        id="dolar",
        nome="Dólar comercial (venda)",
        unidade="R$ por US$",
        periodicidade="diaria",
        fonte="bcb",
        codigo="1",
        url_fonte="https://www3.bcb.gov.br/sgspub/ (série 1)",
        faixa=(0.5, 20.0),
        frescor_dias=7,
    ),
    Serie(
        id="ipca_mes",
        nome="IPCA: variação no mês",
        unidade="% no mês",
        periodicidade="mensal",
        fonte="bcb",
        codigo="433",
        url_fonte="https://www3.bcb.gov.br/sgspub/ (série 433)",
        faixa=(-5.0, 10.0),
        frescor_dias=75,
    ),
    Serie(
        id="ipca_12m",
        nome="IPCA: acumulado em 12 meses",
        unidade="%",
        periodicidade="mensal",
        fonte="bcb",
        codigo="13522",
        url_fonte="https://www3.bcb.gov.br/sgspub/ (série 13522)",
        faixa=(-5.0, 40.0),
        frescor_dias=75,
    ),
    Serie(
        id="desemprego",
        nome="Taxa de desocupação (trimestre móvel)",
        unidade="%",
        periodicidade="mensal",
        fonte="ibge",
        codigo="6381/4099",
        url_fonte="https://sidra.ibge.gov.br/tabela/6381",
        faixa=(0.0, 30.0),
        frescor_dias=120,
        inicio="2012-03-01",
    ),
]

POR_ID = {s.id: s for s in SERIES}
