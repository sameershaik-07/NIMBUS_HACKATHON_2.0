import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// three.js ships only in the admin arena via React.lazy dynamic import,
// so the player bundle stays light for 4G phones.
// esbuild legalComments inline: keeps the /*! Hallmark stamp */ on CSS line 1.
export default defineConfig({
  plugins: [react()],
  esbuild: { legalComments: "inline" },
  build: {
    outDir: "dist",
    sourcemap: true,
    chunkSizeWarningLimit: 600,
  },
  server: {
    port: 5173,
  },
});
