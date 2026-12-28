import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

import { installSyntheticAPI } from "./fixtures"

const now = "2026-11-09T18:00:00.000Z"
const endpoint = "**/api/health/summary"
const report = (checkedAt: string, { mixed = false, cachedRate = false } = {}) => ({
  checkedAt,
  checks: [
    { id: "api", state: "ok", checkedAt },
    {
      id: "sqlite",
      state: "ok",
      checkedAt,
    },
    {
      id: "exchangeRate",
      state: mixed ? "degraded" : "ok",
      checkedAt: cachedRate ? new Date(Date.parse(checkedAt) - 60_000).toISOString() : checkedAt,
      dataDate: mixed ? "2026-11-07" : "2026-11-09",
    },
    {
      id: "reportArchive",
      state: mixed ? "failed" : "ok",
      checkedAt,
    },
  ],
})

const row = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Estado de los servicios" })
    .getByRole("listitem")
    .filter({
      has: page.getByRole("heading", { name, exact: true }),
    })

test("mixed health, timeout and recovery preserve the actual reading", async ({
  page,
  baseURL,
}) => {
  await installSyntheticAPI(page, "current", { origin: baseURL, fixedClock: false })
  await page.clock.install({ time: new Date(now) })
  await page.addInitScript(() => {
    const fetchNormally = window.fetch.bind(window)
    let count = 0
    window.fetch = (input, init) => {
      if (input !== "/api/health/summary" || ++count !== 2) return fetchNormally(input, init)
      // Model a transport that completes even after the caller cancels.
      const { signal, ...options } = init ?? {}
      signal?.addEventListener(
        "abort",
        () => (document.documentElement.dataset.diagnosticAborted = "true"),
      )
      return fetchNormally(input, options)
    }
  })
  let requests = 0
  let release = () => {}
  const late = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(endpoint, async (route) => {
    const request = ++requests
    if (request === 2) await late
    await route.fulfill({ json: report(now, { mixed: request < 3 }) })
  })
  await page.goto("/settings")
  await page.getByRole("link", { name: "Salud de la aplicación" }).focus()
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/console$/)
  const refresh = page.getByRole("button", { name: "Actualizar" })
  await expect(row(page, "Tipo de cambio").getByText("Degradado", { exact: true })).toBeVisible()
  await expect(row(page, "Archivo de reportes").getByText("Fallo", { exact: true })).toBeVisible()
  await refresh.focus()
  await page.keyboard.press("Enter")
  await expect(refresh).toBeDisabled()
  await expect(page.getByRole("status").filter({ hasText: "Comprobando servicios…" })).toBeVisible()
  await expect.poll(() => requests).toBe(2)
  await page.keyboard.press("Enter")
  expect(requests).toBe(2)
  await page.clock.fastForward(4_001)
  await expect(page.locator("html")).toHaveAttribute("data-diagnostic-aborted", "true")
  await expect(row(page, "API").getByText("Fallo", { exact: true })).toBeVisible()
  await expect(row(page, "API").getByText("La API no respondió en 4 segundos.")).toBeVisible()
  for (const service of ["SQLite", "Tipo de cambio", "Archivo de reportes"]) {
    await expect(row(page, service).getByText("Por verificar", { exact: true })).toBeVisible()
    await expect(row(page, service).getByText(/Última lectura/)).toBeVisible()
  }
  await expect(row(page, "Web").getByText("Operativo", { exact: true })).toBeVisible()
  await expect(refresh).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.getByText("Servicios operativos", { exact: true })).toBeVisible()
  const completedLate = page.waitForResponse((response) =>
    response.url().endsWith("/api/health/summary"),
  )
  release()
  await completedLate
  await expect(row(page, "Archivo de reportes").getByText("Operativo")).toBeVisible()
  expect(requests).toBe(3)
})

for (const colorScheme of ["light", "dark"] as const) {
  test(`health console at 390 px in ${colorScheme} expires observations without polling`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme })
    await installSyntheticAPI(page, "current", { origin: baseURL, fixedClock: false })
    await page.clock.install({ time: new Date(now) })
    let requests = 0
    await page.route(endpoint, (route) => {
      requests++
      return route.fulfill({ json: report(now, { cachedRate: true }) })
    })
    await page.goto("/console")
    await expect(page.getByText("Servicios operativos", { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()
    expect(audit.violations).toEqual([])
    await page.clock.fastForward(61_000)
    await expect(
      row(page, "Tipo de cambio").getByText("Por verificar", { exact: true }),
    ).toBeVisible()
    await expect(row(page, "API").getByText("Operativo", { exact: true })).toBeVisible()
    await page.clock.fastForward(60_000)
    await expect(row(page, "API").getByText("Por verificar", { exact: true })).toBeVisible()
    await expect(row(page, "API").getByText(/Última lectura/)).toBeVisible()
    await expect(page.getByText("Servicios operativos", { exact: true })).toHaveCount(0)
    expect(requests).toBe(1)
    await page.getByRole("button", { name: "Actualizar" }).click()
    await expect.poll(() => requests).toBe(2)
    await expect(row(page, "API").getByText("La lectura venció.", { exact: true })).toBeVisible()
  })
}

test("access and transport results never present cached checks as current", async ({
  page,
  baseURL,
}) => {
  await installSyntheticAPI(page, "current", { origin: baseURL })
  let status = 200
  await page.route(endpoint, (route) =>
    route.fulfill({ status, json: status === 200 ? report(now) : { message: "private fixture" } }),
  )
  await page.goto("/console")
  const refresh = page.getByRole("button", { name: "Actualizar" })
  await expect(row(page, "API").getByText("Operativo", { exact: true })).toBeVisible()
  status = 503
  await refresh.click()
  await expect(row(page, "API").getByText("Fallo", { exact: true })).toBeVisible()
  await expect(row(page, "SQLite").getByText(/Última lectura/)).toBeVisible()
  for (const code of [401, 403, 404]) {
    status = code
    await refresh.click()
    await expect(row(page, "API").getByText("Resumen no disponible.")).toBeVisible()
    await expect(row(page, "API").getByText("Por verificar", { exact: true })).toBeVisible()
    await expect(page.getByText(/Última lectura/)).toHaveCount(0)
    await expect(page.getByText("private fixture")).toHaveCount(0)
  }
})

test("HTTP console opens and refreshes without operator credentials", async ({ page, baseURL }) => {
  await installSyntheticAPI(page, "current", { origin: baseURL })
  await page.addInitScript(() => Object.defineProperty(window, "isSecureContext", { value: false }))
  let requests = 0
  await page.route(endpoint, async (route) => {
    requests++
    const headers = await route.request().allHeaders()
    expect(headers.authorization).toBeUndefined()
    expect(headers.cookie).toBeUndefined()
    await route.fulfill({
      json: requests === 3 ? { ...report(now), scope: "private fixture" } : report(now),
    })
  })
  await page.goto("/console")
  await expect(page.getByText("Servicios operativos")).toBeVisible()
  await page.reload()
  await expect(page.getByText("Servicios operativos")).toBeVisible()
  await expect(page.locator("input[type=password]")).toHaveCount(0)
  await page.getByRole("button", { name: "Actualizar" }).click()
  await expect(
    row(page, "API").getByText("La respuesta del diagnóstico no se pudo verificar."),
  ).toBeVisible()
  await expect(page.getByText("private fixture")).toHaveCount(0)
  expect(requests).toBe(3)
})
