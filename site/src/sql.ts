/**
 * DuckDB rodando no navegador (WebAssembly). Carregado só quando o visitante abre o console SQL,
 * para não pesar a primeira visita. Os arquivos .wasm saem do próprio site (sem CDN).
 */
import * as duckdb from "@duckdb/duckdb-wasm";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import { urlDados } from "./dados";

let conexao: Promise<duckdb.AsyncDuckDBConnection> | null = null;

async function iniciar() {
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const worker = new Worker(bundle.mainWorker!);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule);
  const con = await db.connect();
  for (const tabela of ["mensal", "diario"]) {
    const url = new URL(urlDados(`${tabela}.parquet`), location.href).href;
    await db.registerFileURL(`${tabela}.parquet`, url, duckdb.DuckDBDataProtocol.HTTP, false);
    await con.query(`CREATE VIEW ${tabela} AS SELECT * FROM '${tabela}.parquet'`);
  }
  return con;
}

export function conectar() {
  conexao ??= iniciar().catch((e) => {
    conexao = null;
    throw e;
  });
  return conexao;
}

export interface ResultadoSQL {
  colunas: string[];
  linhas: unknown[][];
  ms: number;
}

const LIMITE = 500;

export async function consultar(sql: string): Promise<ResultadoSQL> {
  const con = await conectar();
  const t0 = performance.now();
  const tabela = await con.query(sql);
  const colunas = tabela.schema.fields.map((f) => f.name);
  const linhas: unknown[][] = [];
  for (const linha of tabela.toArray().slice(0, LIMITE)) {
    const obj = linha.toJSON();
    linhas.push(colunas.map((c) => obj[c]));
  }
  return { colunas, linhas, ms: performance.now() - t0 };
}

/** Formata valores do Arrow para exibir na tabela. */
export function celula(v: unknown, coluna: string): string {
  if (v === null || v === undefined) return "—";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  // anos e outros identificadores inteiros não levam separador de milhar ("2025", não "2.025")
  const semMilhar = /(^|_)(ano|year|id|codigo)($|_)/.test(coluna);
  if (typeof v === "bigint") return semMilhar ? v.toString() : v.toLocaleString("pt-BR");
  if (typeof v === "number" && Number.isInteger(v) && semMilhar) return String(v);
  if (typeof v === "number") {
    // colunas DATE chegam como milissegundos desde 1970
    if (/^(data|mes|dia)$/.test(coluna) || /_(data|mes)$/.test(coluna)) return new Date(v).toISOString().slice(0, 10);
    return Number.isInteger(v) ? v.toLocaleString("pt-BR") : v.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  }
  return String(v);
}

export const LIMITE_LINHAS = LIMITE;
