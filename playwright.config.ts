import { defineConfig, devices } from "@playwright/test";

// Roda contra o build de produção (o mesmo que vai para o GitHub Pages).
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://localhost:4181/painel-economico/", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "celular", use: { ...devices["Pixel 7"] } },
  ],
  webServer: { command: "npx vite preview --port 4181 --strictPort", url: "http://localhost:4181/painel-economico/", reuseExistingServer: false },
});
