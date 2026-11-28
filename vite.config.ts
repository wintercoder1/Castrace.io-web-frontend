import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxyHeaders: Record<string, string> = {};
  if (env.CASTTRACE_API_KEY) proxyHeaders.Authorization = `Bearer ${env.CASTTRACE_API_KEY}`;
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api/casttrace": {
          target: env.CASTTRACE_API_URL || "https://api.casttrace.io",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/casttrace/, "/v1"),
          headers: proxyHeaders,
        },
      },
    },
  };
});
