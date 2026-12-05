import { defineConfig } from "vitest/config";

// Separate from vite.config.js so tests don't load the React plugin (and its Vite version).
export default defineConfig({
  test: { include: ["tests/js/**/*.test.js"] },
});
