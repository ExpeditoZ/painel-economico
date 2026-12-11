// Copia só o que o site consome (camada gold + metadados) para site/public/dados.
// O bronze e o silver ficam no repositório, mas não vão para o site.
import { cpSync, mkdirSync, rmSync } from "node:fs";

const destino = "site/public/dados";
rmSync(destino, { recursive: true, force: true });
mkdirSync(destino, { recursive: true });
for (const arq of ["gold/mensal.parquet", "gold/diario.parquet", "gold/mensal.json", "gold/diario.json", "meta/catalogo.json", "meta/execucoes.json"]) {
  cpSync(`data/${arq}`, `${destino}/${arq.split("/")[1]}`);
}
console.log("dados copiados para", destino);
