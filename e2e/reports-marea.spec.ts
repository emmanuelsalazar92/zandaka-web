import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

import { installSyntheticAPI } from "./fixtures"

const reportMenu = (page: Page) => page.getByRole("button", { name: "Más acciones de reportes" })
async function menuAction(page: Page, name: string) {
  await reportMenu(page).click()
  await page.getByRole("menuitem", { name, exact: true }).click()
}
const snapshot = {
  id: 1,
  user_id: 1,
  report_month: "2026-11",
  generated_at: "2026-11-01T18:00:00Z",
  base_currency: "CRC",
  ccss_rule_set_id: 5,
  income_tax_rule_set_id: 6,
  total_crc: 1000,
  total_usd: 2,
  consolidated_amount: 2000,
  exchange_rate_used: 500,
  version: 2,
  is_latest: 1,
  status: "FINALIZED",
  notes: "Versión histórica de prueba",
  created_at: "2026-11-01",
  updated_at: "2026-11-01",
}
async function fixture(page: Page, fail = false, metadataFail = false) {
  await installSyntheticAPI(page)
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname
    expect(request.method()).toBe("GET")
    if (path === "/api/reports")
      return route.fulfill({
        json: [
          {
            ...snapshot,
            captured_on: "2026-11-01",
            rate_source: "stored",
            exchange_rate_id: 17,
            rate_effective_date: "2026-10-31",
            ccss_revision: "2026-01-01 · 2026-01-02 12:00:00",
          },
          {
            ...snapshot,
            id: 2,
            version: 1,
            is_latest: 0,
            total_crc: 3000,
            consolidated_amount: 4000,
          },
        ],
      })
    if (metadataFail && path === "/api/exchange-rate")
      return route.fulfill({ status: 503, json: {} })
    if (/\/reports\/\d+\/html$/.test(path))
      return route.fulfill(
        fail
          ? { status: 503, json: {} }
          : {
              contentType: "text/html",
              body: '<!DOCTYPE html><html lang="es"><head><meta name="color-scheme" content="light"><style>body { color: #172b46; background: white; padding: 20px; }</style><title>Reporte sintético</title></head><body><main><h1>Detalle conservado</h1><p>₡1 000,00 · $2,00</p><script>parent.document.body.dataset.reportScript="executed"</script></main></body></html>',
            },
      )
    return route.fallback()
  })
}
test("legacy fractional archive opens without changing stored totals or loading Vercel analytics in Docker", async ({
  page,
}) => {
  const analyticsRequests: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/_vercel/insights/"))
      analyticsRequests.push(request.url())
  })
  await fixture(page)
  await page.route("**/api/reports?*", (route) =>
    route.fulfill({
      json: [
        {
          ...snapshot,
          total_crc: 1000.00000001,
          total_usd: 2.000000000001,
          consolidated_amount: 2000.1234,
        },
      ],
    }),
  )
  await page.goto("/reports")
  await menuAction(page, "Trazabilidad y notas")
  const details = page.getByRole("dialog", { name: "Trazabilidad y notas" })
  await expect(details).toContainText("CRC 2 000,12")
  await expect(details).toContainText("CRC 1 000,00")
  await details.getByRole("button", { name: "Volver al reporte" }).click()
  await expect(page.getByRole("link", { name: "Descargar PDF" })).toBeVisible()
  await expect(
    page.frameLocator("iframe").getByRole("heading", { name: "Detalle conservado" }),
  ).toBeVisible()
  await page.waitForLoadState("networkidle")
  expect(analyticsRequests).toEqual([])
  await expect(page.locator('script[src*="/_vercel/insights/"]')).toHaveCount(0)
})

test("version selection and comparison are read-only and preserve the stored values", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1000 })
  await fixture(page)
  await page.goto("/reports")
  await expect(page.getByLabel("Versión a consultar")).toHaveValue("1")
  const actions = reportMenu(page)
  await expect(actions).toHaveAccessibleName(
    /Más acciones de reportes · noviembre.*2026, versión 2/i,
  )
  await actions.focus()
  await page.keyboard.press("Enter")
  await page.getByRole("menuitem", { name: "Comparar versiones" }).focus()
  await page.keyboard.press("Enter")
  const compare = page.getByRole("dialog", { name: "Comparación de versiones" })
  await expect(compare.getByLabel("Comparar con otra versión del mismo mes")).toHaveValue("2")
  await expect(compare.getByRole("option")).toHaveCount(1)
  await expect(compare).toContainText("Versión 1")
  await page.keyboard.press("Escape")
  await expect(actions).toBeFocused()
  await expect(page.getByLabel("Versión a consultar")).toHaveValue("1")
  await page.getByLabel("Versión a consultar", { exact: true }).selectOption("2")
  const panel = page.getByRole("region", { name: "Versión histórica seleccionada" })
  await expect(panel.getByRole("link", { name: "Descargar PDF" })).toHaveAttribute(
    "href",
    "/api/reports/2/pdf?disposition=attachment",
  )
  await expect(
    page.frameLocator("iframe").getByRole("heading", { name: "Detalle conservado" }),
  ).toBeVisible()
  expect(await page.locator("body").getAttribute("data-report-script")).toBeNull()
  await menuAction(page, "Trazabilidad y notas")
  const details = page.getByRole("dialog", { name: "Trazabilidad y notas" })
  await expect(details).toContainText("Sin registro")
  await expect(details).toContainText("Versión 1")
  await expect(details).toContainText("CRC 4 000,00")
  await expect(details).toContainText("#5")
  await expect(details).toContainText("#6")
})
test("failed document keeps essential information and download available", async ({ page }) => {
  await fixture(page, true)
  await page.goto("/reports")
  await expect(page.getByText("Vista del documento no disponible", { exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Descargar PDF" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Abrir PDF" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Abrir versión HTML" })).toBeVisible()
  await menuAction(page, "Trazabilidad y notas")
  await expect(page.getByText("Saldo original · CRC", { exact: true })).toBeVisible()
  await expect(page.locator("iframe")).toHaveCount(0)
})

test("document actions track the selected version through a slow preview and recovery", async ({
  page,
}) => {
  await fixture(page)
  const pdfRequests: string[] = []
  page.on("request", (request) => {
    if (/\/reports\/\d+\/pdf$/.test(new URL(request.url()).pathname))
      pdfRequests.push(request.url())
  })
  let finishSlow = () => {}
  const slow = new Promise<void>((resolve) => {
    finishSlow = resolve
  })
  let reads = 0
  await page.route("**/api/reports/2/html", async (route) => {
    const read = ++reads
    if (read === 1) await slow
    if (read === 2) return route.fulfill({ status: 503, json: {} })
    await route
      .fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="es"><head><title>Fixture v1</title></head><body><h1>Contenido de versión 1</h1></body></html>',
      })
      .catch(() => {})
  })
  await page.route("**/api/reports/2/pdf?disposition=attachment", (route) =>
    route.fulfill({
      contentType: "application/pdf",
      headers: { "Content-Disposition": 'attachment; filename="reporte-v1.pdf"' },
      body: "%PDF-1.7",
    }),
  )
  await page.goto("/reports")
  const version = page.getByLabel("Versión a consultar", { exact: true })
  const open = page.getByRole("link", { name: "Abrir PDF" })
  const download = page.getByRole("link", { name: "Descargar PDF" })
  const html = page.getByRole("link", { name: "Abrir versión HTML" })
  await expect(open).toHaveAttribute("href", "/api/reports/1/pdf?disposition=inline")
  await expect(open).toHaveAttribute("target", "_blank")
  await version.selectOption("2")
  await expect.poll(() => reads).toBe(1)
  await expect(page.getByText("Cargando documento histórico…")).toBeVisible()
  await expect(open).toHaveAttribute("href", "/api/reports/2/pdf?disposition=inline")
  await expect(download).toHaveAttribute("href", "/api/reports/2/pdf?disposition=attachment")
  await expect(html).toHaveAttribute("href", "/api/reports/2/html")
  await version.selectOption("1")
  finishSlow()
  await expect(
    page.frameLocator("iframe").getByRole("heading", { name: "Detalle conservado" }),
  ).toBeVisible()
  await version.selectOption("2")
  await expect(page.getByText("Vista del documento no disponible", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Reintentar vista" }).click()
  await expect(
    page.frameLocator("iframe").getByRole("heading", { name: "Contenido de versión 1" }),
  ).toBeVisible()
  expect(pdfRequests).toEqual([])
  const completedDownload = page.waitForEvent("download")
  await download.click()
  expect((await completedDownload).suggestedFilename()).toBe("reporte-v1.pdf")
  expect(pdfRequests.map((url) => new URL(url).pathname)).toEqual(["/api/reports/2/pdf"])
})
test("generation metadata outage leaves the historical archive usable", async ({ page }) => {
  await fixture(page, false, true)
  await page.goto("/reports")
  await expect(page.getByRole("button", { name: "Generar reporte", exact: true })).toBeDisabled()
  await expect(page.getByRole("region", { name: "Versión histórica seleccionada" })).toBeVisible()
})

test("generate and archive only after confirmation and keep the current month", async ({
  page,
}) => {
  await fixture(page)
  const older = { ...snapshot, id: 2, version: 1, is_latest: 0 }
  const created = { ...snapshot, id: 3, version: 3 }
  let current = [snapshot, older]
  let posts = 0
  let archives = 0
  await page.route("**/api/reports?*", (route) => {
    expect(route.request().method()).toBe("GET")
    return route.fulfill({ json: current })
  })
  await page.route("**/api/reports/generate", (route) => {
    expect(route.request().method()).toBe("POST")
    expect(route.request().postDataJSON()).toMatchObject({
      report_month: "2026-11",
      rate_mode: "manual",
      usd_to_crc_rate: 500,
    })
    posts++
    current = [created, { ...snapshot, is_latest: 0 }, older]
    return route.fulfill({ status: 201, json: { data: created } })
  })
  await page.route("**/api/reports/3/archive", (route) => {
    expect(route.request().method()).toBe("PATCH")
    archives++
    current = [snapshot, older]
    return route.fulfill({ json: { data: { ...created, status: "ARCHIVED" } } })
  })
  await page.goto("/reports")
  const generate = page.getByRole("button", { name: "Generar reporte", exact: true })
  const version = page.getByLabel("Versión a consultar", { exact: true })
  const actions = reportMenu(page)
  await expect(version).toHaveValue("1")
  await generate.click()
  const form = page.getByRole("dialog", { name: "Generar reporte" })
  await form.getByRole("button", { name: "Cancelar", exact: true }).click()
  await expect(generate).toBeFocused()
  expect(posts).toBe(0)
  await generate.click()
  await form.getByLabel("Origen de la cotización").click()
  await page.getByRole("option", { name: "Cotización manual de USD a CRC" }).click()
  await form.getByLabel("Cotización manual de USD a CRC").fill("500")
  await form.getByRole("button", { name: "Generar reporte", exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(version).toHaveValue("3")
  expect(posts).toBe(1)

  await menuAction(page, "Archivar")
  const archive = page.getByRole("alertdialog", { name: "¿Archivar el reporte?" })
  await expect(archive.getByRole("button", { name: "Cancelar" })).toBeFocused()
  await archive.getByRole("button", { name: "Cancelar" }).click()
  await expect(actions).toBeFocused()
  await expect(version).toHaveValue("3")
  expect(archives).toBe(0)

  await menuAction(page, "Archivar")
  await archive.getByRole("button", { name: "Archivar reporte", exact: true }).click()
  await expect(archive).toHaveCount(0)
  await expect(version).toHaveValue("1")
  await expect(page.getByLabel("Mes del reporte")).toHaveValue("2026-11")
  await expect(page.getByRole("link", { name: "Abrir PDF" })).toHaveAttribute(
    "href",
    "/api/reports/1/pdf?disposition=inline",
  )
  await expect(actions).toBeFocused()
  expect(archives).toBe(1)
})

test("24 months, keyboard selection, archive refresh and selected-version fallback", async ({
  page,
}) => {
  await fixture(page)
  const months = Array.from({ length: 24 }, (_, index) => ({
    ...snapshot,
    id: 100 + index,
    report_month: new Date(Date.UTC(2026, 10 - index, 1)).toISOString().slice(0, 7),
  })).reverse()
  const older = { ...snapshot, id: 2, version: 1, is_latest: 0 }
  let listing = [...months, older]
  let fails = false
  let listReads = 0
  await page.route("**/api/reports?*", (route) => {
    listReads++
    return fails ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: listing })
  })
  await page.goto("/reports")
  const month = page.getByLabel("Mes del reporte", { exact: true })
  const version = page.getByLabel("Versión a consultar", { exact: true })
  const download = page.getByRole("link", { name: "Descargar PDF" })
  await expect(month).toHaveValue("2026-11")
  await expect(version).toHaveValue("100")
  await expect(month.locator("option")).toHaveCount(24)
  expect(
    await month
      .locator("optgroup")
      .evaluateAll((groups) => groups.map((group) => group.getAttribute("label"))),
  ).toEqual(["2026", "2025", "2024"])
  expect(
    await month
      .locator("option")
      .evaluateAll((options) => options.map((option) => option.getAttribute("value"))),
  ).toEqual(months.map((item) => item.report_month).reverse())
  await month.focus()
  await page.keyboard.press("ArrowDown")
  await expect(month).toHaveValue("2026-10")
  await expect(month).toBeFocused()
  await expect(version).toHaveCount(0)
  await reportMenu(page).click()
  await expect(page.getByRole("menuitem", { name: "Comparar versiones" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await month.selectOption("2024-12")
  await expect(download).toHaveAttribute("href", "/api/reports/123/pdf?disposition=attachment")
  await month.selectOption("2026-11")
  await expect(version).toHaveValue("100")
  await version.focus()
  await page.keyboard.press("ArrowDown")
  await expect(version).toHaveValue("2")
  await expect(version).toBeFocused()
  await expect(download).toHaveAttribute("href", "/api/reports/2/pdf?disposition=attachment")

  await menuAction(page, "Actualizar archivo")
  await expect.poll(() => listReads).toBe(2)
  await expect(page.getByText("Consultando archivo de reportes…")).toHaveCount(0)
  await expect(version).toHaveValue("2")
  await expect(reportMenu(page)).toBeFocused()
  listing = months
  await menuAction(page, "Actualizar archivo")
  await expect(
    page.getByRole("status").filter({ hasText: "La versión anterior ya no está disponible" }),
  ).toContainText("versión 2")
  await expect(version).toHaveCount(0)
  await expect(download).toHaveAttribute("href", "/api/reports/100/pdf?disposition=attachment")
  fails = true
  await menuAction(page, "Actualizar archivo")
  await expect(page.getByRole("alert").filter({ hasText: "Consulta de reportes" })).toBeVisible()
  await expect(month).toHaveValue("2026-11")
  fails = false
  listing = []
  await menuAction(page, "Actualizar archivo")
  await expect(page.getByText("Todavía no hay reportes", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Generar mi primer reporte" })).toBeEnabled()
})
for (const width of [390, 1440])
  for (const colorScheme of ["light", "dark"] as const)
    for (const scale of [100, 200])
      test(`reports ${width} ${colorScheme} ${scale}%: responsive accessible archive`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 900 })
        await page.emulateMedia({ colorScheme })
        await fixture(page)
        await page.goto("/reports")
        await expect(
          page.getByRole("region", { name: "Versión histórica seleccionada" }),
        ).toBeVisible()
        await expect(
          page.frameLocator("iframe").getByRole("heading", { name: "Detalle conservado" }),
        ).toBeVisible()
        await page.addStyleTag({ content: `html {font-size:${scale}% !important;}` })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          width + 1,
        )
        if (scale === 100) {
          const frame = (await page.locator("iframe").boundingBox())!
          const month = (await page.getByLabel("Mes del reporte").boundingBox())!
          for (const name of ["Abrir PDF", "Descargar PDF"]) {
            const action = (await page.getByRole("link", { name }).boundingBox())!
            expect(action.y + action.height).toBeLessThan(frame.y)
            if (width === 1440) {
              expect(action.y + action.height).toBeLessThan(900)
              expect(Math.abs(action.y + action.height - month.y - month.height)).toBeLessThan(8)
            }
          }
          if (width === 1440) expect(frame.y).toBeLessThan(450)
        }
        const axe = await new AxeBuilder({ page })
          .exclude("iframe")
          .setLegacyMode()
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
        expect(
          axe.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) })),
        ).toEqual([])
        if (scale === 100)
          await page.screenshot({ path: info.outputPath("reports-marea.png"), fullPage: true })
      })

test("saved trace is visible in the selected version", async ({ page }) => {
  await fixture(page)
  await page.goto("/reports")
  await menuAction(page, "Trazabilidad y notas")
  const details = page.getByRole("dialog", { name: "Trazabilidad y notas" })
  await expect(details).toContainText("Registro de Zandaka #17")
  await expect(details).toContainText("2026-10-31")
  await expect(details).toContainText("2026-11-01")
  await expect(details).toContainText("#5 · 2026-01-01")
})
