import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

import { installSyntheticAPI } from "./fixtures"

const now = "2026-11-09T18:00:00.000Z"
const endpoint = "**/api/diagnostics/health"
const report = (checkedAt: string, { mixed = false, cachedRate = false } = {}) => ({
  checkedAt,
  checks: [
    { id: "api", scope: "process-response", state: "ok", reasonCode: "API_REACHED", checkedAt },
    {
      id: "sqlite",
      scope: "ledger-single-row-read",
      state: "ok",
      reasonCode: "SQLITE_READ_OK",
      checkedAt,
    },
    {
      id: "exchangeRate",
      scope: "dashboard-reference-accounting-date",
      state: mixed ? "degraded" : "ok",
      reasonCode: mixed ? "FX_STALE" : "FX_CURRENT",
      checkedAt: cachedRate ? new Date(Date.parse(checkedAt) - 60_000).toISOString() : checkedAt,
      dataDate: mixed ? "2026-11-07" : "2026-11-09",
    },
    {
      id: "reportArchive",
      scope: "archive-single-header-sample",
      state: mixed ? "failed" : "ok",
      reasonCode: mixed ? "ARCHIVE_UNAVAILABLE" : "ARCHIVE_EMPTY",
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
      if (input !== "/api/diagnostics/health" || ++count !== 2) return fetchNormally(input, init)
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
    response.url().endsWith("/api/diagnostics/health"),
  )
  release()
  await completedLate
  await expect(
    row(page, "Archivo de reportes").getByText("El archivo está disponible y vacío."),
  ).toBeVisible()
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
  for (const [code, message] of [
    [401, "Acceso restringido"],
    [403, "Acceso restringido"],
    [404, "Diagnóstico desactivado"],
  ] as const) {
    status = code
    await refresh.click()
    await expect(page.getByRole("status").filter({ hasText: message })).toBeVisible()
    await expect(row(page, "API").getByText("Por verificar", { exact: true })).toBeVisible()
    await expect(page.getByText(/Última lectura/)).toHaveCount(0)
    await expect(page.getByText("private fixture")).toHaveCount(0)
  }
})

test("loopback reuses an approved operator via the password manager and respects revocation", async ({
  page,
  baseURL,
}) => {
  await installSyntheticAPI(page, "current", { origin: baseURL })
  const token = "B".repeat(43)
  let revoked = false
  const saved: string[] = []
  await page.exposeFunction("saveForTest", (value: string) => saved.push(value))
  await page.addInitScript(() => {
    Object.defineProperties(navigator.credentials, {
      store: {
        value: async (item: { password: string }) => {
          await (
            window as Window & { saveForTest?: (value: string) => Promise<void> }
          ).saveForTest?.(item.password)
          return item
        },
      },
      get: {
        value: async (options: { password: boolean; mediation: string }) =>
          options.password && options.mediation === "required"
            ? { id: "zandaka-operator", type: "password", password: "B".repeat(43) }
            : null,
      },
    })
  })
  await page.route(endpoint, (route) => {
    const request = route.request()
    expect(request.url()).not.toContain(token)
    if (request.headers().authorization !== `Bearer ${token}` || revoked)
      return route.fulfill({ status: 401, json: {} })
    return route.fulfill({ json: report(now) })
  })
  await page.goto("/console")
  const login = async (value: string) => {
    await page.getByLabel("Token de operador").fill(value)
    await page.getByLabel(/Guardar en el gestor/).check()
    await page.getByRole("button", { name: "Consultar diagnóstico" }).click()
  }
  await login("C".repeat(43))
  await expect(page.getByText("Acceso restringido", { exact: true })).toBeVisible()
  expect(saved).toEqual([])
  await login(token)
  await expect.poll(() => saved.length).toBe(1)
  expect(saved).toEqual([token])
  await page.reload()
  await page.getByRole("button", { name: "Usar acceso guardado" }).click()
  for (const label of ["API", "SQLite", "Tipo de cambio", "Archivo de reportes"]) {
    await expect(row(page, label).getByText("Operativo", { exact: true })).toBeVisible()
    await expect(row(page, label).locator("time").first()).toHaveAttribute("datetime", now)
  }
  revoked = true
  await page.getByRole("button", { name: "Actualizar" }).click()
  await expect(page.getByText("Acceso restringido", { exact: true })).toBeVisible()
  await expect(row(page, "SQLite").locator("time")).toHaveCount(0)
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie])),
  ).not.toContain(token)
})

test("operator token stays in the console and is cleared on sign-out", async ({
  page,
  baseURL,
}) => {
  await installSyntheticAPI(page, "current", { origin: baseURL })
  const token = "A".repeat(43)
  const requests: (string | undefined)[] = []
  await page.route(endpoint, (route) => {
    const authorization = route.request().headers().authorization
    requests.push(authorization)
    return authorization === `Bearer ${token}`
      ? route.fulfill({ json: report(now) })
      : route.fulfill({ status: 401, json: {} })
  })
  await page.goto("/console")
  await page.getByLabel("Token de operador").fill(token)
  await page.getByRole("button", { name: "Consultar diagnóstico" }).click()
  await expect(page.getByText("Servicios operativos", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Actualizar" }).click()
  await expect.poll(() => requests.length).toBe(3)
  await page.getByRole("button", { name: "Cerrar acceso de operador" }).click()
  await expect(page.getByText("Acceso restringido", { exact: true })).toBeVisible()
  await expect(page.getByLabel("Token de operador")).toHaveValue("")
  expect(requests).toEqual([undefined, `Bearer ${token}`, `Bearer ${token}`, undefined])
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain(token)
})
