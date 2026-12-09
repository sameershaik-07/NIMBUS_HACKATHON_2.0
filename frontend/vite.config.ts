import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxyTarget = (env.VITE_DEV_PROXY_TARGET || env.VITE_HTTP_API || "").replace(/\/$/, "");

  return {
    plugins: [react()],
    esbuild: { legalComments: "inline" },
    build: {
      outDir: "dist",
      sourcemap: true,
      chunkSizeWarningLimit: 600,
    },
    server: {
      port: 5173,
      // Local dev calls /api to avoid browser CORS during development. The
      // production build keeps the absolute API URL from VITE_HTTP_API.
      ...(proxyTarget
        ? {
            proxy: {
              "/api": {
                target: proxyTarget,
                changeOrigin: true,
                secure: true,
                rewrite: (path: string) => path.replace(/^\/api/, ""),
              },
            },
          }
        : {}),
    },
  };
});
