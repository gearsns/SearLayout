import { defineConfig } from "vitest/config";

// ロジックだけを試すので、ブラウザ環境は使わない
export default defineConfig({ test: { environment: "node", include: ["src/**/*.test.ts"] } });
