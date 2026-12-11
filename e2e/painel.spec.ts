import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("mostra os indicadores mais recentes e o status da qualidade", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("pipeline de dados");
  await expect(page.getByTestId("atualizacao")).toContainText(/\d+\/\d+ verificações de qualidade ok/);
  const tiles = page.getByRole("region", { name: "Valores mais recentes" });
  for (const nome of ["Selic (meta)", "IPCA 12 meses", "Juro real", "Dólar", "Desemprego"]) await expect(tiles.getByText(nome)).toBeVisible();
  await expect(tiles).toContainText("%");
  await expect(page.locator(".grafico")).toHaveCount(6);
  await expect(page.locator(".grafico path.linha").first()).toHaveAttribute("d", /^M[\d.]+ [\d.]+/);
});

test("trocar o período redesenha os gráficos", async ({ page }) => {
  await page.goto("./");
  const linha = page.locator(".grafico path.linha").first();
  const antes = await linha.getAttribute("d");
  await page.getByRole("button", { name: "Desde 2000" }).click();
  await expect(page.getByRole("button", { name: "Desde 2000" })).toHaveAttribute("aria-pressed", "true");
  await expect(linha).not.toHaveAttribute("d", antes!);
});

test("tooltip mostra data e valor ao passar sobre o gráfico", async ({ page, isMobile }) => {
  test.skip(isMobile, "hover não existe no celular; lá o toque faz o mesmo papel");
  await page.goto("./");
  const plot = page.locator(".grafico .plot").first();
  await plot.scrollIntoViewIfNeeded();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  await expect(plot.locator(".tooltip")).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  await expect(plot.locator(".tooltip")).toContainText("%");
});

test("corrige um valor pelo IPCA", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("Valor em reais").fill("100");
  await page.getByLabel("Mês inicial").selectOption("2020-01-01");
  await page.getByLabel("Mês final").selectOption("2020-12-01");
  // IPCA de 2020 foi 4,52% (IBGE)
  await expect(page.getByTestId("correcao")).toContainText("R$ 104,52");
  await expect(page.getByTestId("correcao")).toContainText("4,52%");
});

test("roda SQL no navegador com DuckDB", async ({ page }) => {
  await page.goto("./#sql");
  await page.getByRole("button", { name: "Inflação por ano" }).click();
  const res = page.getByTestId("resultado-sql");
  await expect(res).toContainText("ipca_ano", { timeout: 40_000 });
  await expect(res.locator("tbody tr").first()).toBeVisible();
  // ano sem separador de milhar e 2020 = 4,52%
  await expect(res.locator("tr", { hasText: /^2020/ })).toContainText("4,52");

  await page.getByLabel("Consulta SQL").fill("SELECT count(*) AS meses FROM mensal WHERE juro_real < 0");
  await page.getByRole("button", { name: "Executar" }).click();
  await expect(res.locator("th")).toHaveText(["meses"]);

  await page.getByLabel("Consulta SQL").fill("SELECT coluna_que_nao_existe FROM mensal");
  await page.getByLabel("Consulta SQL").press("Control+Enter");
  await expect(page.locator(".erro-sql")).toContainText(/coluna_que_nao_existe/i);
});

test("mostra arquitetura, execuções, qualidade e dicionário sem estourar a largura", async ({ page }) => {
  await page.goto("./#pipeline");
  await expect(page.getByRole("list", { name: "Arquitetura do pipeline" }).locator("li")).toHaveCount(7);
  await expect(page.getByRole("heading", { name: "Últimas execuções" })).toBeVisible();
  await page.getByRole("button", { name: "Ver todas" }).click();
  await expect(page.getByTestId("qualidade")).toContainText("IPCA 12m oficial = acumulado do mensal");
  await expect(page.locator("#dicionario")).toContainText("juro_real");
  const largura = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(largura).toBeLessThanOrEqual(0);
});
