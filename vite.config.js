import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es", rollupOptions: { output: { inlineDynamicImports: true } } },
  server: {
    watch: { ignored: ["**/release/**"] },
  },
  build: {
    rollupOptions: {
      input: { index: "index.html", projectReader: "src/utils/open-project-file.js" },
      preserveEntrySignatures: "exports-only",
      output: {
        entryFileNames: chunk => chunk.name === "projectReader" ? "project-reader.js" : "assets/[name]-[hash].js",
        manualChunks: {
          react: ["react", "react-dom"],
          three: ["three"],
        },
      },
    },
  },
});
