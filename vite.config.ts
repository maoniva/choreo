import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": `${import.meta.dirname}/web/src` } },
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0 },
  // The page as you change it: `npm run dev`, over the running service.
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:4747", "/media": "http://127.0.0.1:4747", "/framed": "http://127.0.0.1:4747" } },
});
