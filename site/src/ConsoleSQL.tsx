import { useState } from "react";
import type { Catalogo } from "./dados";
import type { ResultadoSQL } from "./sql";

// O DuckDB só é baixado quando a primeira consulta roda.
const modulo = () => import("./sql");
const LIMITE_LINHAS = 500;
let celula: (v: unknown, c: string) => string = (v) => String(v);

const EXEMPLOS = [
  {
    rotulo: "Inflação por ano",
    sql: `-- IPCA acumulado em cada ano (produto das variações mensais)
SELECT year(mes) AS ano,
       round((exp(sum(ln(1 + ipca_mes / 100))) - 1) * 100, 2) AS ipca_ano
FROM mensal
WHERE ipca_mes IS NOT NULL
GROUP BY ano
HAVING count(*) = 12
ORDER BY ano DESC;`,
  },
  {
    rotulo: "Ciclos da Selic",
    sql: `-- Cada mudança da meta Selic e quanto ela variou
SELECT data, selic_meta,
       selic_meta - lag(selic_meta) OVER (ORDER BY data) AS variacao
FROM diario
QUALIFY variacao <> 0
ORDER BY data DESC
LIMIT 20;`,
  },
  {
    rotulo: "Maiores altas do dólar",
    sql: `-- Dias com maior alta percentual do dólar
SELECT data, dolar,
       round((dolar / lag(dolar) OVER (ORDER BY data) - 1) * 100, 2) AS alta_pct
FROM diario
QUALIFY alta_pct IS NOT NULL
ORDER BY alta_pct DESC
LIMIT 10;`,
  },
  {
    rotulo: "Juro real médio por ano",
    sql: `SELECT year(mes) AS ano,
       round(avg(juro_real), 2) AS juro_real_medio,
       round(avg(desemprego), 1) AS desemprego_medio
FROM mensal
GROUP BY ano
ORDER BY ano DESC;`,
  },
];

export function ConsoleSQL({ catalogo }: { catalogo: Catalogo }) {
  const [sql, setSql] = useState(EXEMPLOS[0].sql);
  const [res, setRes] = useState<ResultadoSQL | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [rodando, setRodando] = useState(false);

  async function rodar(texto = sql) {
    setRodando(true);
    setErro(null);
    try {
      const sql = await modulo();
      celula = sql.celula;
      setRes(await sql.consultar(texto));
    } catch (e) {
      setRes(null);
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setRodando(false);
    }
  }

  return (
    <section id="sql" className="card bloco">
      <h2>Consulte os dados com SQL</h2>
      <p className="muted">
        DuckDB compilado para WebAssembly lê os arquivos Parquet da camada gold direto do site. Tabelas: <code>mensal</code> ({catalogo.tabelas.mensal?.linhas} linhas) e <code>diario</code> (
        {catalogo.tabelas.diario?.linhas} linhas). As colunas estão no dicionário de dados, mais abaixo.
      </p>
      <div className="chips" role="group" aria-label="Exemplos de consulta">
        {EXEMPLOS.map((ex) => (
          <button
            key={ex.rotulo}
            className="chip"
            onClick={() => {
              setSql(ex.sql);
              rodar(ex.sql);
            }}
          >
            {ex.rotulo}
          </button>
        ))}
      </div>
      <textarea
        className="editor"
        value={sql}
        spellCheck={false}
        aria-label="Consulta SQL"
        rows={9}
        onChange={(e) => setSql(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            rodar();
          }
        }}
      />
      <div className="acoes">
        <button className="primario" onClick={() => rodar()} disabled={rodando}>
          {rodando ? "Executando…" : "Executar"}
        </button>
        <span className="muted small">Ctrl+Enter executa. Na primeira vez o DuckDB (cerca de 10 MB) é baixado.</span>
      </div>
      {erro && (
        <pre className="erro-sql" role="alert">
          {erro}
        </pre>
      )}
      {res && (
        <div className="resultado-sql" data-testid="resultado-sql">
          <p className="muted small">
            {res.linhas.length} {res.linhas.length === 1 ? "linha" : "linhas"}
            {res.linhas.length === LIMITE_LINHAS ? ` (mostrando as primeiras ${LIMITE_LINHAS})` : ""} · {res.ms.toFixed(0)} ms
          </p>
          <div className="tabela-rolagem">
            <table>
              <thead>
                <tr>
                  {res.colunas.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {res.linhas.map((l, i) => (
                  <tr key={i}>
                    {l.map((v, j) => (
                      <td key={j} className={typeof v === "number" || typeof v === "bigint" ? "num" : ""}>
                        {celula(v, res.colunas[j])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
