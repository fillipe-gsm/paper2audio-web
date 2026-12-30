import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    setupFiles: ["./tests/unit/setup.js"],
    include: ["tests/unit/**/*.test.js"],
    restoreMocks: true,
    clearMocks: true,
  },
});
