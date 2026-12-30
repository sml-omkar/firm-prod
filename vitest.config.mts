import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  oxc: false,
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": path.resolve(__dirname, "src"), "server-only": path.resolve(__dirname, "tests/empty.ts") } },
  test: { environment: "node", testTimeout: 60000, hookTimeout: 60000, fileParallelism: false, env: { UPLOAD_DIR: "./data/test-uploads" } },
});
