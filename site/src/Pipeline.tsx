import { useState } from "react";
import { dataBR, num, type Dados } from "./dados";

const REPO = "https://github.com/ExpeditoZ/painel-economico";

function Arquitetura() {
  const etapas = [
    { t: "Fontes", d: "API SGS do Banco Central e API de agregados do IBGE. Abertas, sem chave." },
    { t: "Ingestão", d: "Python agendado no GitHub Actions, todo dia. Carga incremental com novas tentativas." },
    { t: "Bronze", d: "Resposta original de cada requisição, em JSONL. Só acrescenta, nunca edita." },
    { t: "Silver", d: "Uma tabela Parquet por série: tipada, sem duplicatas, sem datas futuras." },
    { t: "Gold", d: "Tabelas diária e mensal em Parquet, com IPCA indexado e juro real." },
    { t: "Qualidade", d: "36 verificações. Se uma falhar, nada é gravado nem publicado." },
    { t: "Consumo", d: "Este site no GitHub Pages: gráficos e SQL com DuckDB no navegador." },
  ];
  return (
    <ol className="fluxo" aria-label="Arquitetura do pipeline">
      {etapas.map((e, i) => (
        <li key={e.t}>
          <span className="passo">{i + 1}</span>
          <strong>{e.t}</strong>
          <span className="muted small">{e.d}</span>
        </li>
      ))}
    </ol>
  );
}

export function Pipeline({ dados }: { dados: Dados }) {
  const { catalogo, execucoes } = dados;
  const [verTodas, setVerTodas] = useState(false);
  const qualidade = verTodas ? catalogo.qualidade : catalogo.qualidade.filter((r) => r.status !== "ok");
  const icone = { ok: "✓", aviso: "!", erro: "✕" } as const;
  return (
    <section id="pipeline">
      <h2>Como os dados chegam aqui</h2>
      <Arquitetura />

      <div className="duas-colunas">
        <div className="card bloco">
          <h3>Últimas execuções</h3>
          <p className="muted small">
            Histórico completo em <a href={`${REPO}/actions`}>GitHub Actions</a>.
          </p>
          <div className="tabela-rolagem">
            <table>
              <thead>
                <tr>
                  <th>Início (UTC)</th>
                  <th>Status</th>
                  <th className="num">Linhas novas</th>
                  <th className="num">Duração</th>
                </tr>
              </thead>
              <tbody>
                {execucoes.slice(0, 8).map((ex) => (
                  <tr key={ex.inicio}>
                    <td>
                      {dataBR(ex.inicio)} {ex.inicio.slice(11, 16)}
                    </td>
                    <td>
                      <span className={`selo ${ex.status}`}>
                        <span aria-hidden="true">{icone[ex.status]}</span> {ex.status}
                      </span>
                    </td>
                    <td className="num">{Object.values(ex.series).reduce((s, x) => s + x.novas, 0).toLocaleString("pt-BR")}</td>
                    <td className="num">{num(ex.duracao_s, 1)} s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card bloco">
          <h3>Verificações de qualidade</h3>
          <p className="muted small">
            {catalogo.qualidade.filter((r) => r.status === "ok").length} de {catalogo.qualidade.length} ok na última execução.{" "}
            <button className="link" onClick={() => setVerTodas(!verTodas)}>
              {verTodas ? "Mostrar só problemas" : "Ver todas"}
            </button>
          </p>
          {qualidade.length === 0 ? (
            <p className="selo ok">
              <span aria-hidden="true">✓</span> Nenhum problema encontrado.
            </p>
          ) : (
            <ul className="qualidade" data-testid="qualidade">
              {qualidade.map((r) => (
                <li key={r.verificacao + r.alvo}>
                  <span className={`selo ${r.status}`}>
                    <span aria-hidden="true">{icone[r.status]}</span> {r.status}
                  </span>
                  <span>
                    <strong>{r.verificacao}</strong> · <code>{r.alvo}</code>
                    <br />
                    <span className="muted small">{r.detalhe}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card bloco" id="dicionario">
        <h3>Dicionário de dados</h3>
        <h4>Séries coletadas</h4>
        <div className="tabela-rolagem">
          <table>
            <thead>
              <tr>
                <th>Série</th>
                <th>Fonte</th>
                <th>Unidade</th>
                <th>Período</th>
                <th className="num">Linhas</th>
              </tr>
            </thead>
            <tbody>
              {catalogo.series.map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.nome}
                    <br />
                    <code className="small">{s.id}</code>
                  </td>
                  <td>
                    {s.fonte}
                    <br />
                    <span className="muted small">código {s.codigo}</span>
                  </td>
                  <td>{s.unidade}</td>
                  <td>
                    {dataBR(s.primeira)} a {dataBR(s.ultima)}
                  </td>
                  <td className="num">{s.linhas.toLocaleString("pt-BR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {Object.entries(catalogo.tabelas).map(([nome, t]) => (
          <div key={nome}>
            <h4>
              Tabela <code>{nome}</code> <span className="muted small">({t.linhas.toLocaleString("pt-BR")} linhas)</span>
            </h4>
            <dl className="colunas">
              {Object.entries(t.colunas).map(([c, d]) => (
                <div key={c}>
                  <dt>
                    <code>{c}</code>
                  </dt>
                  <dd>{d}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
