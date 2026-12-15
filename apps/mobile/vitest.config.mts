import { defineConfig } from "vitest/config";

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  test: {
    environment: "node",
    include: [
      "agent/**/*.test.ts",
      "backup/**/*.test.ts",
      "catalogs/**/*.test.ts",
      "controllers/**/*.test.ts",
      "diet/**/*.test.ts",
      "measurements/**/*.test.ts",
      "persistence/**/*.test.ts",
      "platform/**/*.test.ts",
      "shell/**/*.test.ts",
      "storage/**/*.test.ts",
      "training/**/*.test.ts",
    ],
    mockReset: true,
    restoreMocks: true,
  },
});
