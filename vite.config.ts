import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({ mode }) => ({
  // r188 removed the WebGL GTAO pass. Keep only that addon from r187,
  // with its bare three imports resolved to the application's renderer.
  resolve: {
    dedupe: ["three"],
    alias: {
      "three/examples/jsm/postprocessing/GTAOPass.js":
        "three-gtao/examples/jsm/postprocessing/GTAOPass.js",
    },
  },
  plugins: [
    react(),
    // Servers that start together can pick the same inspector port, and one then exits.
    cloudflare(mode === "ci" ? { persistState: false, inspectorPort: false } : {}),
  ],
}));
