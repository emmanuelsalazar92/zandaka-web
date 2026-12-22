import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"

import { installSyntheticAPI } from "./fixtures"

const description = "Lote de revisión familiar · " + "ReferenciaExtensaSinEspacios".repeat(7)
test("a linked transfer opens either original and returns focus to history", async ({
  page,
  baseURL,
}) => {
  await fixture(page, "success", baseURL)
  await page.setViewportSize({ width: 390, height: 844 })
  const debit = { ...movement(2), description: "Salida del banco A" }
  const credit = { ...movement(1), description: "Entrada del banco B" }
  const side = (record: typeof debit) => ({
    id: record.id,
    date: record.date,
    description: record.description,
    currency: record.lines[0].accountCurrency,
    amount: record.lines[0].amount,
  })
  const link = { state: "linked", outflow: side(debit), inflow: side(credit) }
  await page.route("**/api/transactions?**", (route) =>
    route.fulfill({
      json: {
        data: [
          { ...debit, importedTransferCounterpartId: credit.id },
          { ...credit, importedTransferCounterpartId: debit.id },
        ],
        meta: {
          page: 1,
          pageSize: 10,
          totalItems: 2,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: false,
        },
      },
    }),
  )
  await page.route(/\/api\/transactions\/[12]\?/, (route) =>
    route.fulfill({
      json: {
        ...(new URL(route.request().url()).pathname.endsWith("/2") ? debit : credit),
        importedTransferLink: link,
      },
    }),
  )
  await page.goto("/transactions")
  const trigger = page.getByRole("button", { name: "Ver detalle del movimiento 2" })
  await expect(page.getByText("Transferencia vinculada", { exact: true })).toHaveCount(2)
  await trigger.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("heading", { name: "Contraparte · Movimiento #1" })).toBeVisible()
  await dialog.getByRole("button", { name: "Ver contraparte" }).click()
  await expect(dialog.getByRole("heading", { name: "Contraparte · Movimiento #2" })).toBeVisible()
  await dialog.getByRole("button", { name: "Volver al historial" }).click()
  await expect(trigger).toBeFocused()
})

for (const theme of ["light", "dark"] as const) {
  test(`reviews, confirms and unlinks a transfer on mobile in ${theme}`, async ({
    page,
    baseURL,
  }) => {
    await fixture(page, "success", baseURL)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: theme })
    const debit = { ...movement(2), description: "Salida del banco A" }
    const first = { ...movement(1), description: "Entrada referencia ALFA" }
    const second = { ...movement(5), description: "Entrada referencia BETA" }
    const summarize = (record: typeof debit, accountId: number, accountName: string) => ({
      id: record.id,
      lineId: record.lines[0].id,
      accountId,
      envelopeId: record.lines[0].envelopeId,
      accountName,
      categoryName: "Ahorros",
      date: record.date,
      description: record.description,
      currency: record.lines[0].accountCurrency,
      amount: record.lines[0].amount,
      type: record.type,
    })
    const anchor = summarize(debit, 1, "Banco A")
    const candidates = [
      { ...summarize(first, 2, "Banco B"), previousLinkId: null },
      { ...summarize(second, 3, "Banco C"), previousLinkId: null },
    ]
    const mutations: unknown[] = [],
      searches: URLSearchParams[] = []
    let state: "none" | "linked" | "unlinked" = "none"
    const link = () =>
      state === "none" ? { state } : { state, id: 17, outflow: anchor, inflow: candidates[1] }
    await page.route(/\/api\/transactions\/[25]\?/, (route) =>
      route.fulfill({
        json: {
          ...(new URL(route.request().url()).pathname.endsWith("/2") ? debit : second),
          importedTransferLink: link(),
        },
      }),
    )
    await page.route("**/api/transactions/2/imported-transfer-candidates?**", (route) => {
      expect(route.request().method()).toBe("GET")
      const query = new URL(route.request().url()).searchParams
      searches.push(query)
      const items = query.get("q") === "BETA" ? candidates.slice(1) : candidates
      return route.fulfill({ json: { anchor, items, page: 1, pageSize: 10, hasNext: false } })
    })
    await page.route("**/api/transactions/imported-transfer-links", async (route) => {
      expect(route.request().method()).toBe("POST")
      mutations.push(route.request().postDataJSON())
      if (mutations.length === 1) return route.fulfill({ status: 409, json: {} })
      state = "linked"
      if (mutations.length === 2) return route.abort("failed")
      return route.fulfill({ json: link() })
    })
    await page.route("**/api/transactions/imported-transfer-links/17/unlink", (route) => {
      expect(route.request().method()).toBe("POST")
      expect(route.request().postDataJSON()).toEqual({ userId: 1 })
      state = "unlinked"
      return route.fulfill({ json: link() })
    })
    await page.goto("/transactions")
    const opener = page.getByRole("button", { name: "Ver detalle del movimiento 2" })
    await opener.click()
    const search = page.getByRole("button", { name: "Buscar contraparte" })
    await search.focus()
    await page.keyboard.press("Enter")
    await expect(page.getByLabel("Descripción, referencia o ID")).toBeFocused()
    await expect(
      page.getByRole("button", { name: /Revisar movimiento [15]: Entrada/ }),
    ).toHaveCount(2)
    expect(mutations).toHaveLength(0)
    await expect.poll(() => searches[0]?.get("days")).toBe("5")
    await page.getByLabel("Días antes y después").fill("12")
    await page.getByLabel("Descripción, referencia o ID").fill("BETA")
    await page.getByRole("button", { name: "Buscar", exact: true }).click()
    const select = page.getByRole("button", { name: /Revisar movimiento 5/ })
    await expect(page.getByRole("button", { name: /Revisar movimiento 1:/ })).toHaveCount(0)
    expect(searches.at(-1)?.get("days")).toBe("12")
    await select.click()
    await page.getByRole("button", { name: "Cancelar", exact: true }).click()
    await expect(select).toBeFocused()
    await select.click()
    await page.getByRole("button", { name: "Ver ficha de la contraparte" }).click()
    await expect(page.getByRole("heading", { name: "Descripción completa" })).toBeVisible()
    await page.getByRole("button", { name: "Volver al historial" }).click()
    await expect(page.getByRole("button", { name: "Ver ficha de la contraparte" })).toBeFocused()
    await page.getByRole("button", { name: "Confirmar vínculo" }).click()
    await expect(page.getByRole("button", { name: "Actualizar ficha" })).toBeVisible()
    await page.getByRole("button", { name: "Actualizar ficha" }).click()
    await search.click()
    await select.click()
    await page.getByRole("button", { name: "Confirmar vínculo" }).click()
    await expect(page.getByText("Resultado por verificar")).toBeVisible()
    await page.getByRole("button", { name: "Reintentar", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Contraparte · Movimiento #5" })).toBeVisible()
    expect(mutations[2]).toEqual(mutations[1])
    expect(mutations[2]).toEqual({ userId: 1, outflowId: 2, inflowId: 5, previousLinkId: null })
    await page.getByRole("button", { name: "Desvincular", exact: true }).click()
    await page.getByRole("button", { name: "Confirmar desvinculación" }).click()
    await expect(page.getByText("Transferencia desvinculada", { exact: true })).toBeVisible()
    await expect(search).toBeVisible()
  })
}

function movement(id: number) {
  const type = (["INCOME", "EXPENSE", "TRANSFER", "ADJUSTMENT"] as const)[(id - 1) % 4]
  const line = {
    id: id * 10,
    accountId: 1,
    accountName: "Cuenta de viajes de largo plazo",
    accountCurrency: "USD",
    institutionName: "Banco Horizonte",
    envelopeId: 1,
    categoryName: "Reserva familiar y proyectos de largo plazo",
    envelopeActive: true,
    amount: type === "INCOME" ? 1234.56 : -1234.56,
  }
  return {
    id,
    userId: 1,
    date: `2026-11-${String(6 - Math.floor((id - 1) / 10)).padStart(2, "0")}`,
    createdAt: "2026-11-07 01:00:00",
    type,
    description: `${description} · #${id}`,
    correction: { available: false, reason: "NO_AUDITED_CORRECTION_FLOW" },
    lines:
      type === "TRANSFER"
        ? [
            line,
            {
              ...line,
              id: id * 10 + 1,
              accountId: 2,
              accountName: "Ahorros",
              envelopeId: 2,
              categoryName: "Reserva",
              amount: 1234.56,
            },
          ]
        : type === "ADJUSTMENT"
          ? [line, { ...line, id: id * 10 + 1, accountId: 3, accountCurrency: "CRC", amount: 200 }]
          : [line],
  }
}
async function fixture(
  page: Page,
  mode:
    | "success"
    | "error"
    | "slow"
    | "malformed"
    | "unknown"
    | "envelope-error"
    | "shrinking" = "success",
  origin?: string,
) {
  await installSyntheticAPI(page, "current", { origin })
  const reads: string[] = [],
    details: number[] = []
  let release: () => void = () => {},
    envelopeReads = 0
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/api/accounts", (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          name: "Cuenta de viajes de largo plazo",
          currency: "USD",
          is_active: 1,
          institution_name: "Banco Horizonte",
        },
        { id: 2, name: "Ahorros", currency: "USD", is_active: 1 },
        { id: 3, name: "Diaria", currency: "CRC", is_active: 1 },
      ],
    }),
  )
  await page.route("**/api/reports/envelope-balances?**", (route) => {
    envelopeReads++
    return mode === "envelope-error" && envelopeReads === 1
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: [{ envelopeId: 1, categoryId: 1, categoryName: "Reserva", balance: 100 }],
        })
  })
  await page.route("**/api/transactions?**", async (route) => {
    expect(route.request().method()).toBe("GET")
    const url = new URL(route.request().url()),
      query = url.searchParams,
      current = Number(query.get("page")),
      size = Number(query.get("pageSize"))
    reads.push(url.search)
    if (mode === "error" && reads.length === 1)
      return route.fulfill({ status: 503, json: { error: { message: "Private backend detail" } } })
    if (mode === "malformed") return route.fulfill({ json: { data: [], meta: { totalItems: 0 } } })
    if (mode === "slow" && current === 2) await gate
    let rows = Array.from({ length: 60 }, (_, i) => movement(i + 1))
    if (mode === "shrinking" && reads.length > 1) rows = rows.slice(0, 5)
    if (query.get("q") === "nadie") rows = []
    if (query.get("type")) rows = rows.filter((row) => row.type === query.get("type"))
    const data = rows.slice((current - 1) * size, current * size)
    if (mode === "unknown")
      for (const row of data)
        row.lines = [
          {
            ...row.lines[0],
            accountId: 999,
            accountCurrency: "",
            accountName: "Cuenta sin identificar",
          },
        ]
    return route.fulfill({
      json: {
        data,
        meta: {
          page: current,
          pageSize: size,
          totalItems: rows.length,
          totalPages: Math.ceil(rows.length / size),
          hasNextPage: current * size < rows.length,
          hasPrevPage: current > 1,
        },
      },
    })
  })
  await page.route(/\/api\/transactions\/\d+\?/, (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/").at(-1))
    details.push(id)
    return route.fulfill({ json: movement(id) })
  })
  return {
    reads,
    details,
    release,
    get envelopeReads() {
      return envelopeReads
    },
  }
}
async function choose(page: Page, name: string, value: string) {
  await page.getByRole("combobox", { name, exact: true }).click()
  await page.getByRole("option", { name: value, exact: true }).click()
}
const rows = (page: Page) => page.getByTestId("history-row")
const status = (page: Page) => page.getByTestId("history-status")

for (const width of [360, 390, 1440])
  for (const theme of ["light", "dark"] as const)
    for (const scale of [100, 200])
      for (const font of width === 360 && scale === 200
        ? ["system", "Arial", "Verdana"]
        : ["system"])
        for (const density of ["Compacta", "Cómoda"])
          test(`history ${width}px ${theme} ${scale}% ${font} ${density}`, async ({
            page,
          }, info) => {
            await page.setViewportSize({ width, height: 1000 })
            await page.emulateMedia({ colorScheme: theme })
            await fixture(page)
            await page.goto("/transactions")
            await expect(rows(page)).toHaveCount(10)
            await page.getByRole("button", { name: density, exact: true }).click()
            await expect(page.getByRole("button", { name: density, exact: true })).toHaveAttribute(
              "aria-pressed",
              "true",
            )
            await page.getByRole("button", { name: "Filtros", exact: true }).click()
            await page.locator("#filter-keyword").fill("lote")
            await page.getByRole("button", { name: "Aplicar", exact: true }).click()
            await expect(status(page)).toContainText("1–10 de 60")

            await page.evaluate(
              ({ scale, font }) => {
                document.documentElement.style.fontSize = `${scale}%`
                if (font !== "system") document.body.style.fontFamily = `"${font}",sans-serif`
              },
              { scale, font },
            )
            const main = page.locator("main#main-content")
            const geometry = () =>
              main.evaluate((root) => {
                const box = root.getBoundingClientRect(),
                  errors: string[] = []
                for (const el of root.querySelectorAll<HTMLElement>(
                  "section,article,button,a,input,h1,h2,h3,label,p,nav",
                )) {
                  const rect = el.getBoundingClientRect(),
                    style = getComputedStyle(el)
                  const preview =
                    style.textOverflow === "ellipsis" || Number(style.webkitLineClamp) > 0
                  if (
                    rect.width &&
                    (rect.left < Math.max(0, box.left) - 1 ||
                      rect.right > Math.min(innerWidth, box.right) + 1 ||
                      (!preview && el.scrollWidth > el.clientWidth + 1))
                  )
                    errors.push(
                      `${el.tagName}:${el.textContent?.slice(0, 35)} ${rect.left}/${rect.right} ${el.scrollWidth}/${el.clientWidth}`,
                    )
                }
                return errors
              })
            await expect.poll(geometry).toEqual([])
            await page.getByRole("button", { name: "Filtros", exact: true }).click()
            await expect(page.locator("#filter-keyword")).toBeVisible()
            await expect.poll(geometry).toEqual([])
            await page.getByRole("button", { name: "Filtros", exact: true }).click()
            const transfer = rows(page).filter({
              has: page.getByRole("button", { name: "Ver detalle del movimiento 3", exact: true }),
            })
            const mixed = rows(page).filter({
              has: page.getByRole("button", { name: "Ver detalle del movimiento 4", exact: true }),
            })
            await expect(transfer).toContainText("Transferencia")
            await expect(transfer).toContainText("Salida")
            await expect(transfer).toContainText("Entrada")
            await expect(transfer).not.toContainText("USD 0,00")
            await expect(mixed).toContainText("CRC")
            await expect(mixed).toContainText("USD")
            const axe = await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
              .analyze()
            expect(
              axe.violations.map((v) => ({ id: v.id, targets: v.nodes.map((n) => n.target) })),
            ).toEqual([])
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.screenshot({
              path: info.outputPath(`history-${width}-${theme}-${scale}-${font}-${density}.png`),
            })
          })

test("a batch of 50 preserves applied filters, density, page and scroll when opening full detail", async ({
  page,
}) => {
  const state = await fixture(page)
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  await page.locator("#filter-keyword").fill("lote")
  await page.getByRole("button", { name: "Aplicar", exact: true }).click()
  await expect(status(page)).toContainText("1–10 de 60")

  await choose(page, "Movimientos por página", "50")
  await expect(rows(page)).toHaveCount(50)
  await expect(status(page)).toHaveAttribute("aria-live", "polite")
  await expect(status(page)).toContainText("1–50 de 60")
  const trigger = page.getByRole("button", { name: "Ver detalle del movimiento 50", exact: true })
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  const scroll = await page.evaluate(() => window.scrollY),
    reads = state.reads.length
  const dialog = page.getByRole("dialog", { name: "Detalle del movimiento", exact: true })
  await expect(dialog.getByText(`${description} · #50`, { exact: true })).toHaveText(
    `${description} · #50`,
  )
  await page.keyboard.press("Escape")
  await expect(trigger).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scroll, 0)
  expect(state.reads).toHaveLength(reads)
  await expect(page.getByRole("region", { name: "Filtros aplicados" })).toContainText('"lote"')
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click()
  await expect(status(page)).toContainText("51–60 de 60")
  await expect(rows(page)).toHaveCount(10)
  expect(state.reads.at(-1)).toContain("q=lote")
  expect(state.reads.at(-1)).toContain("page=2")
  expect(state.reads.at(-1)).toContain("pageSize=50")
  await choose(page, "Movimientos por página", "25")
  await expect(status(page)).toContainText("1–25 de 60")
  await expect(rows(page)).toHaveCount(25)
  expect(state.reads.at(-1)).toContain("page=1")
})

test("applied filters use Spanish labels and can be removed independently", async ({ page }) => {
  await fixture(page)
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  await choose(page, "Tipo", "Gasto")
  await page.getByRole("button", { name: "Aplicar", exact: true }).click()
  await expect(page.getByRole("region", { name: "Filtros aplicados" })).toContainText("Tipo: Gasto")
  await expect(page.getByRole("region", { name: "Filtros aplicados" })).not.toContainText("EXPENSE")
  await page.getByRole("button", { name: "Quitar filtro Tipo: Gasto", exact: true }).click()
  await expect(status(page)).toContainText("de 60 movimientos")
  await expect(page.getByRole("region", { name: "Filtros aplicados" })).toHaveCount(0)
})

test("confirmed empty results have one useful exit and clear the applied search", async ({
  page,
}) => {
  await fixture(page)
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  await page.locator("#filter-keyword").fill("nadie")
  await page.getByRole("button", { name: "Aplicar", exact: true }).click()
  await expect(
    page.getByText("Ningún movimiento coincide con los filtros", { exact: true }),
  ).toHaveCount(1)
  await expect(rows(page)).toHaveCount(0)
  await expect(status(page)).toContainText("Sin movimientos")
  await page.getByRole("button", { name: "Quitar filtros", exact: true }).first().click()
  await expect(rows(page)).toHaveCount(10)
})

for (const mode of ["error", "malformed"] as const)
  test(`history ${mode}: no stale or fictitious zero result`, async ({ page }) => {
    const state = await fixture(page, mode)
    await page.goto("/transactions")
    await expect(page.getByText("No pudimos cargar los movimientos", { exact: true })).toBeVisible()
    await expect(rows(page)).toHaveCount(0)
    await expect(
      page.getByText("Ningún movimiento coincide con los filtros", { exact: true }),
    ).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Volver a intentar", exact: true })).toBeVisible()
    if (mode === "error") {
      await page.getByRole("button", { name: "Volver a intentar", exact: true }).click()
      await expect(rows(page)).toHaveCount(10)
      expect(state.reads).toHaveLength(2)
    }
  })

test("late responses cannot replace a newer filter result", async ({ page }) => {
  const state = await fixture(page, "slow")
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click()
  await expect(status(page)).toContainText("Cargando página 2")
  await expect(rows(page)).toHaveCount(0)
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  await page.locator("#filter-keyword").fill("nadie")
  await page.getByRole("button", { name: "Aplicar", exact: true }).click()
  await expect(status(page)).toContainText("Sin movimientos")
  state.release()
  await expect(rows(page)).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Filtros aplicados" })).toContainText('"nadie"')
})

for (const viewport of [
  { width: 1024, height: 576 },
  { width: 588, height: 485 },
  { width: 512, height: 288 },
]) {
  test("filters by keyboard at " + viewport.width, async ({ page }) => {
    await page.setViewportSize(viewport)
    await fixture(page)
    await page.goto("/transactions")
    await expect(rows(page)).toHaveCount(10)
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    await page.getByRole("button", { name: "Filtros", exact: true }).press("Enter")
    const apply = page.getByRole("button", { name: "Aplicar", exact: true })
    await expect(apply).toBeFocused()
    await expect(apply).toBeInViewport({ ratio: 1 })
    await page.keyboard.press("Tab")
    const clear = page.getByRole("button", { name: "Limpiar", exact: true })
    await expect(clear).toBeFocused()
    await expect(clear).toBeInViewport({ ratio: 1 })
    await page.getByPlaceholder("Sin mínimo").fill("100")
    await page.getByPlaceholder("Sin máximo").fill("10")
    await apply.click()
    await expect(page.locator("#filter-amount-min")).toBeFocused()
    await clear.click()
    await expect(page.locator("#history-filters")).toBeHidden()
    await expect(rows(page)).toHaveCount(10)
  })
}

test("invalid ranges stay editable and never request misleading results", async ({ page }) => {
  const state = await fixture(page)
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  await page.locator("#filter-date-from").fill("2026-11-03")
  await page.locator("#filter-date-to").fill("2026-11-01")
  const reads = state.reads.length
  await page.getByRole("button", { name: "Aplicar", exact: true }).click()
  await expect(page.locator("#history-filter-error")).toContainText("La fecha Desde")
  await expect(page.locator("#filter-date-from")).toBeFocused()
  expect(state.reads).toHaveLength(reads)
  await page.locator("#filter-date-from").fill("")
  await page.locator("#filter-date-to").fill("")
  await page.locator("#filter-amount-min").fill("-1")
  await page.locator("#filter-amount-max").fill("-10")
  await page.getByRole("button", { name: "Aplicar", exact: true }).click()
  await expect(page.locator("#history-filter-error")).toContainText("El importe mínimo")
  expect(state.reads).toHaveLength(reads)
})

test("missing account currency stays unknown rather than becoming CRC", async ({ page }) => {
  await fixture(page, "unknown")
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await expect(rows(page).first()).toContainText("Importe por confirmar")
  await expect(rows(page).first()).not.toContainText("CRC")
})

test("failed envelope filters retry only on request and preserve the draft", async ({ page }) => {
  const state = await fixture(page, "envelope-error")
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  await choose(page, "Cuenta", "Cuenta de viajes de largo plazo")
  await expect(
    page.getByRole("button", { name: "Volver a cargar sobres", exact: true }),
  ).toBeVisible()
  await page.locator("#filter-keyword").fill("borrador conservado")
  expect(state.envelopeReads).toBe(1)
  await page.getByRole("button", { name: "Volver a cargar sobres", exact: true }).click()
  await choose(page, "Sobre", "Reserva")
  expect(state.envelopeReads).toBe(2)
  await expect(page.locator("#filter-keyword")).toHaveValue("borrador conservado")
})

test("comfortable desktop rows provide more space without changing data or requesting it again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const state = await fixture(page)
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  const height = (await rows(page).first().boundingBox())!.height,
    reads = state.reads.length
  await page.getByRole("button", { name: "Cómoda", exact: true }).click()
  expect((await rows(page).first().boundingBox())!.height).toBeGreaterThan(height)
  expect(state.reads).toHaveLength(reads)
  await expect(rows(page)).toHaveCount(10)
})

test("a page removed from the result set recovers to the last available page", async ({ page }) => {
  const state = await fixture(page, "shrinking")
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  await page.getByRole("button", { name: "Página siguiente", exact: true }).click()
  await expect(status(page)).toContainText("Mostrando 1–5 de 5 movimientos. Página 1 de 1.")
  await expect(rows(page)).toHaveCount(5)
  expect(state.reads.at(-1)).toContain("page=1")
})

test("keyboard paging retains an accessible focus target in pagination", async ({ page }) => {
  await fixture(page)
  await page.goto("/transactions")
  await expect(rows(page)).toHaveCount(10)
  const pagination = page.getByRole("navigation", { name: "Paginación de movimientos" })
  const next = pagination.getByRole("button", { name: "Página siguiente", exact: true })
  await next.focus()
  await next.press("Enter")
  await expect(status(page)).toContainText("11–20 de 60")
  expect(await pagination.evaluate((element) => element.contains(document.activeElement))).toBe(
    true,
  )
  await choose(page, "Movimientos por página", "50")
  await expect(status(page)).toContainText("1–50 de 60")
  expect(await pagination.evaluate((element) => element.contains(document.activeElement))).toBe(
    true,
  )
  await pagination.getByRole("button", { name: "Última página", exact: true }).click()
  await expect(status(page)).toContainText("51–60 de 60")
  expect(await pagination.evaluate((element) => element.contains(document.activeElement))).toBe(
    true,
  )
  await pagination.getByRole("button", { name: "Primera página", exact: true }).click()
  await expect(status(page)).toContainText("1–50 de 60")
  expect(await pagination.evaluate((element) => element.contains(document.activeElement))).toBe(
    true,
  )
})
