import { useEffect, useMemo, useState } from "react";
import { brl, carregar, dataBR, mesCurto, num, pontos, type Dados } from "./dados";
import { Grafico } from "./Grafico";
import { ConsoleSQL } from "./ConsoleSQL";
import { Pipeline } from "./Pipeline";

const REPO = "https://github.com/ExpeditoZ/painel-economico";
const PERIODOS = [
  { id: "5", rotulo: "5 anos", anos: 5 },
  { id: "10", rotulo: "10 anos", anos: 10 },
  { id: "tudo", rotulo: "Desde 2000", anos: 99 },
] as const;
type Periodo = (typeof PERIODOS)[number]["id"];

export default function App() {
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<Periodo>("10");

  useEffect(() => {
    carregar().then(setDados, (e) => setErro(String(e.message ?? e)));
  }, []);

  // Links com âncora (#sql, #pipeline) só têm onde rolar depois que os dados chegam.
  useEffect(() => {
    if (dados && location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [dados]);

  return (
    <>
      <header className="topo">
        <div className="wrap topo-in">
          <a href="#" className="marca">
            <span className="logo" aria-hidden="true">
              <svg viewBox="0 0 100 100"><polyline points="18,70 40,48 58,60 82,30" /></svg>
            </span>
            Painel econômico
          </a>
          <nav aria-label="Seções">
            <a href="#indicadores">Indicadores</a>
            <a href="#sql">SQL</a>
            <a href="#pipeline">Pipeline</a>
            <a href={REPO}>GitHub</a>
          </nav>
        </div>
      </header>
      <main className="wrap">
        <section className="hero">
          <h1>Indicadores do Brasil, atualizados por um pipeline de dados aberto</h1>
          <p className="lead">
            Todo dia um script Python agendado no GitHub Actions coleta Selic, IPCA, dólar e desemprego nas APIs do Banco Central e do IBGE, valida os dados e publica as tabelas que este site
            lê. Sem servidor e sem banco de dados: as consultas SQL rodam no seu navegador.
          </p>
          {dados && <Atualizacao dados={dados} />}
        </section>

        {erro && <p className="erro" role="alert">Não foi possível carregar os dados: {erro}</p>}
        {!dados && !erro && <p className="muted">Carregando dados…</p>}
        {dados && (
          <>
            <Resumo dados={dados} />
            <section id="indicadores">
              <div className="secao-topo">
                <h2>Indicadores</h2>
                <div className="segmentado" role="group" aria-label="Período dos gráficos">
                  {PERIODOS.map((p) => (
                    <button key={p.id} aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>
                      {p.rotulo}
                    </button>
                  ))}
                </div>
              </div>
              <Graficos dados={dados} anos={PERIODOS.find((p) => p.id === periodo)!.anos} />
            </section>
            <Correcao dados={dados} />
            <ConsoleSQL catalogo={dados.catalogo} />
            <Pipeline dados={dados} />
          </>
        )}
      </main>
      <footer className="rodape">
        <div className="wrap">
          Fontes: <a href="https://dadosabertos.bcb.gov.br/">Banco Central (SGS)</a> e <a href="https://sidra.ibge.gov.br/">IBGE (SIDRA)</a>. Projeto de portfólio, sem relação com essas instituições.
          Código aberto (MIT) em <a href={REPO}>github.com/ExpeditoZ/painel-economico</a>.
        </div>
      </footer>
    </>
  );
}

function Atualizacao({ dados }: { dados: Dados }) {
  const ultima = dados.execucoes[0];
  const quando = new Date(dados.catalogo.atualizado_em);
  const q = dados.catalogo.qualidade;
  const erros = q.filter((r) => r.status === "erro").length;
  const avisos = q.filter((r) => r.status === "aviso").length;
  return (
    <p className="status-linha" data-testid="atualizacao">
      <span className={`selo ${erros ? "erro" : avisos ? "aviso" : "ok"}`}>
        <span aria-hidden="true">{erros ? "✕" : avisos ? "!" : "✓"}</span> {q.length - erros - avisos}/{q.length} verificações de qualidade ok
      </span>
      <span className="muted">
        Atualizado em {quando.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
        {ultima ? ` · execução levou ${num(ultima.duracao_s, 1)} s` : ""}
      </span>
    </p>
  );
}

function ultimoValido(datas: string[], valores: (number | null)[]) {
  for (let i = valores.length - 1; i >= 0; i--) if (valores[i] !== null) return { d: datas[i], v: valores[i] as number, i };
  return null;
}

function Resumo({ dados }: { dados: Dados }) {
  const { mensal, diario } = dados;
  const selic = ultimoValido(diario.data, diario.selic_meta);
  const dolar = ultimoValido(diario.data, diario.dolar);
  const ipca = ultimoValido(mensal.mes, mensal.ipca_12m);
  const desemp = ultimoValido(mensal.mes, mensal.desemprego);
  const juro = ultimoValido(mensal.mes, mensal.juro_real);
  const anoAntes = (u: { d: string; v: number } | null, datas: string[], valores: (number | null)[]) => {
    if (!u) return null;
    const alvo = `${Number(u.d.slice(0, 4)) - 1}${u.d.slice(4)}`;
    let melhor: number | null = null;
    for (let i = 0; i < datas.length && datas[i] <= alvo; i++) if (valores[i] !== null) melhor = valores[i];
    return melhor;
  };
  const tiles = [
    { rotulo: "Selic (meta)", u: selic, fmt: (v: number) => `${num(v)}%`, sub: "ao ano", ant: anoAntes(selic, diario.data, diario.selic_meta), quando: selic && dataBR(selic.d), suf: "p.p." },
    { rotulo: "IPCA 12 meses", u: ipca, fmt: (v: number) => `${num(v)}%`, sub: "acumulado", ant: anoAntes(ipca, mensal.mes, mensal.ipca_12m), quando: ipca && mesCurto(ipca.d), suf: "p.p." },
    { rotulo: "Juro real", u: juro, fmt: (v: number) => `${num(v)}%`, sub: "Selic − IPCA", ant: anoAntes(juro, mensal.mes, mensal.juro_real), quando: juro && mesCurto(juro.d), suf: "p.p." },
    { rotulo: "Dólar", u: dolar, fmt: (v: number) => brl(v), sub: "venda", ant: anoAntes(dolar, diario.data, diario.dolar), quando: dolar && dataBR(dolar.d), suf: "" },
    { rotulo: "Desemprego", u: desemp, fmt: (v: number) => `${num(v, 1)}%`, sub: "trimestre móvel", ant: anoAntes(desemp, mensal.mes, mensal.desemprego), quando: desemp && mesCurto(desemp.d), suf: "p.p." },
  ];
  return (
    <section className="tiles" aria-label="Valores mais recentes">
      {tiles.map((t) => {
        const delta = t.u && t.ant !== null ? t.u.v - t.ant : null;
        return (
          <div key={t.rotulo} className="card tile">
            <span className="muted small">{t.rotulo}</span>
            <strong className="tile-valor">{t.u ? t.fmt(t.u.v) : "—"}</strong>
            <span className="muted small">
              {t.sub} · {t.quando}
            </span>
            {delta !== null && (
              <span className="small delta">
                {delta > 0 ? "▲" : delta < 0 ? "▼" : "="} {t.suf ? `${num(Math.abs(delta))} ${t.suf}` : brl(Math.abs(delta))} em 12 meses
              </span>
            )}
          </div>
        );
      })}
    </section>
  );
}

function Graficos({ dados, anos }: { dados: Dados; anos: number }) {
  const { mensal, diario } = dados;
  const corte = useMemo(() => {
    const ultimo = diario.data[diario.data.length - 1];
    return `${Number(ultimo.slice(0, 4)) - anos}${ultimo.slice(4)}`;
  }, [diario, anos]);
  const filtra = (ps: { d: string; v: number }[]) => ps.filter((p) => p.d >= corte);
  const pct = (casas = 1) => (v: number) => `${num(v, casas)}%`;
  return (
    <div className="grade-graficos">
      <Grafico titulo="Meta da taxa Selic (% ao ano)" pontos={filtra(pontos(diario.data, diario.selic_meta))} formatar={pct(2)} degrau nota="Definida pelo Copom. Muda em degraus, nas reuniões." />
      <Grafico titulo="IPCA acumulado em 12 meses (%)" pontos={filtra(pontos(mensal.mes, mensal.ipca_12m))} formatar={pct()} mensal nota="Inflação oficial (IBGE), série 13522 do Banco Central." />
      <Grafico titulo="Juro real (% ao ano)" pontos={filtra(pontos(mensal.mes, mensal.juro_real))} formatar={pct()} mensal zero nota="Calculado pelo pipeline: Selic média do mês descontada do IPCA 12 meses." />
      <Grafico titulo="Dólar comercial (R$)" pontos={filtra(pontos(diario.data, diario.dolar))} formatar={(v) => `R$ ${num(v)}`} nota="Cotação de venda (PTAX), dias úteis." />
      <Grafico titulo="Taxa de desocupação (%)" pontos={filtra(pontos(mensal.mes, mensal.desemprego))} formatar={pct()} mensal nota="PNAD Contínua (IBGE), trimestre móvel. Série começa em 2012." />
      <Grafico titulo="IPCA no mês (%)" pontos={filtra(pontos(mensal.mes, mensal.ipca_mes))} formatar={pct(2)} mensal zero nota="Variação mensal da inflação." />
    </div>
  );
}

function Correcao({ dados }: { dados: Dados }) {
  const { mensal } = dados;
  const meses = mensal.mes.filter((_, i) => mensal.ipca_indice[i] !== null);
  const [valor, setValor] = useState("100");
  const [de, setDe] = useState(meses.find((m) => m.startsWith("2015-01")) ?? meses[0]);
  const [ate, setAte] = useState(meses[meses.length - 1]);
  const idx = (m: string) => mensal.ipca_indice[mensal.mes.indexOf(m)] as number;
  const v = Number(valor.replace(/\./g, "").replace(",", "."));
  // O índice do mês já inclui a inflação daquele mês: corrigir "a partir de" um mês usa o índice do mês anterior.
  const anterior = (m: string) => {
    const i = mensal.mes.indexOf(m);
    return i > 0 && mensal.ipca_indice[i - 1] !== null ? (mensal.ipca_indice[i - 1] as number) : 100;
  };
  const fator = de <= ate ? idx(ate) / anterior(de) : anterior(ate) / idx(de);
  const opcoes = meses.map((m) => (
    <option key={m} value={m}>
      {mesCurto(m)}
    </option>
  ));
  return (
    <section id="correcao" className="card bloco">
      <h2>Correção pelo IPCA</h2>
      <p className="muted">Usa o número-índice que o pipeline calcula a partir da variação mensal. É a mesma conta da Calculadora do Cidadão do Banco Central.</p>
      <div className="form-linha">
        <label>
          Valor (R$)
          <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} aria-label="Valor em reais" />
        </label>
        <label>
          De
          <select value={de} onChange={(e) => setDe(e.target.value)} aria-label="Mês inicial">
            {opcoes}
          </select>
        </label>
        <label>
          Até
          <select value={ate} onChange={(e) => setAte(e.target.value)} aria-label="Mês final">
            {opcoes}
          </select>
        </label>
      </div>
      {Number.isFinite(v) && v > 0 ? (
        <p className="resultado" data-testid="correcao">
          {brl(v)} de {mesCurto(de)} equivalem a <strong>{brl(v * fator)}</strong> em {mesCurto(ate)}
          <span className="muted"> · inflação no período: {num((fator - 1) * 100)}%</span>
        </p>
      ) : (
        <p className="muted">Digite um valor maior que zero.</p>
      )}
    </section>
  );
}
