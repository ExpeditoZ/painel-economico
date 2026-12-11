import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Site publicado em https://expeditoz.github.io/painel-economico/
export default defineConfig({
  root: "site",
  base: "/painel-economico/",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
});
