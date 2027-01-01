import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), {
    name: "font-licenses",
    generateBundle() {
      for (const font of ["geist", "geist-mono"]) {
        const name = font + "-LICENSE.txt";
        this.emitFile({ type: "asset", fileName: "assets/" + name, source: readFileSync("src/web/design/fonts/" + name) });
      }
    },
  }],
  base: "./",
  root: "src/web",
  publicDir: "../../public",
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
});
