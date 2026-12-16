import { defineConfig } from "@playwright/test"

const apiDirectory = process.env.ZANDAKA_TRANSFER_QA_API
if (!apiDirectory) throw new Error("Set ZANDAKA_TRANSFER_QA_API to the API checkout for this test")

export default defineConfig({
  testDir: "./e2e-integration",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3313",
    browserName: "chromium",
    viewport: { width: 390, height: 844 },
    locale: "es-CR",
    timezoneId: "America/Costa_Rica",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `"${process.execPath}" -r ts-node/register tests/helpers/serve-transfer-acceptance.ts`,
      cwd: apiDirectory,
      url: "http://127.0.0.1:3312/api/__transfer_acceptance",
      reuseExistingServer: false,
    },
    {
      command: `"${process.execPath}" node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3313`,
      url: "http://127.0.0.1:3313",
      reuseExistingServer: false,
    },
  ],
})
