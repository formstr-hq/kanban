import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    license: { fileName: "third-party-licenses.md" },
    rollupOptions: {
      output: {
        manualChunks: {
          "react-runtime": ["react", "react-dom/client", "react-router-dom"],
        },
      },
    },
  },
  test: { include: ["{src,tests}/**/*.{test,spec}.{ts,tsx}"] },
});
