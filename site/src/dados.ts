/** Tipos e carga das tabelas gold (JSON colunar gerado pelo pipeline). */

export interface Mensal {
  mes: string[];
  selic_meta_media: (number | null)[];
  selic_meta_fim: (number | null)[];
  dolar_medio: (number | null)[];
  dolar_fim: (number | null)[];
  ipca_mes: (number | null)[];
  ipca_12m: (number | null)[];
  desemprego: (number | null)[];
  ipca_indice: (number | null)[];
  juro_real: (number | null)[];
}
export interface Diario {
  data: string[];
  selic_meta: (number | null)[];
  dolar: (number | null)[];
}
export interface Resultado {
  verificacao: string;
  alvo: string;
  status: "ok" | "aviso" | "erro";
  detalhe: string;
}
export interface Catalogo {
  atualizado_em: string;
  series: { id: string; nome: string; unidade: string; periodicidade: string; fonte: string; codigo: string; url_fonte: string; linhas: number; primeira: string; ultima: string }[];
  tabelas: Record<string, { linhas: number; colunas: Record<string, string> }>;
  qualidade: Resultado[];
}
export interface Execucao {
  inicio: string;
  duracao_s: number;
  modo: string;
  status: "ok" | "aviso" | "erro";
  series: Record<string, { requisicoes: number; registros_recebidos: number; linhas: number; novas: number; ultima: string }>;
  qualidade: { ok: number; avisos: number; erros: number };
}

export const urlDados = (arq: string) => `${import.meta.env.BASE_URL}dados/${arq}`;

async function json<T>(arq: string): Promise<T> {
  const r = await fetch(urlDados(arq));
  if (!r.ok) throw new Error(`Falha ao carregar ${arq} (${r.status})`);
  return r.json();
}

export async function carregar() {
  const [mensal, diario, catalogo, execucoes] = await Promise.all([
    json<Mensal>("mensal.json"),
    json<Diario>("diario.json"),
    json<Catalogo>("catalogo.json"),
    json<Execucao[]>("execucoes.json"),
  ]);
  return { mensal, diario, catalogo, execucoes };
}
export type Dados = Awaited<ReturnType<typeof carregar>>;

/** Pontos (data, valor) sem nulos. */
export function pontos(datas: string[], valores: (number | null)[]): { d: string; v: number }[] {
  const out: { d: string; v: number }[] = [];
  datas.forEach((d, i) => {
    const v = valores[i];
    if (v !== null && v !== undefined) out.push({ d, v });
  });
  return out;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const mesCurto = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
export const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
export const num = (v: number, casas = 2) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
