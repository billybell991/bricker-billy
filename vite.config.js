import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    // `wrangler pages dev` runs the Pages Functions (sign-in, usage) locally
    proxy: { "/api": "http://127.0.0.1:8799" },
  },
});
