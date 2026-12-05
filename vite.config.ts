import { defineConfig } from "vite";

// NOTE: The cross-origin isolation lets ONNX Runtime use several threads
// (SharedArrayBuffer); without it, it runs on one, slower, but it still runs.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  base: "./",
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
  test: { testTimeout: 120000 },
} as any);
