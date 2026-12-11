// Gera as capturas de tela do README a partir do build local (npm run build && npm run preview).
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:4180/painel-economico/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.5, colorScheme: "light", reducedMotion: "reduce" });
await page.goto(base);
await page.locator(".grafico").first().waitFor();
await page.screenshot({ path: "docs/painel.png" });

await page.locator("#indicadores").scrollIntoViewIfNeeded();
const plot = page.locator(".grafico .plot").nth(2);
const box = await plot.boundingBox();
await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2);
await page.locator("#indicadores").screenshot({ path: "docs/graficos.png" });

await page.getByRole("button", { name: "Ciclos da Selic" }).click();
await page.getByTestId("resultado-sql").waitFor({ timeout: 40000 });
await page.locator("#sql").screenshot({ path: "docs/sql.png" });

await page.getByRole("button", { name: "Ver todas" }).click();
await page.locator("#pipeline").screenshot({ path: "docs/pipeline.png" });
await browser.close();
console.log("capturas em docs/");
