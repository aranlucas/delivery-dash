import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // Servers that start together can pick the same inspector port, and one then exits.
    cloudflare(mode === "ci" ? { persistState: false, inspectorPort: false } : {}),
  ],
}));
