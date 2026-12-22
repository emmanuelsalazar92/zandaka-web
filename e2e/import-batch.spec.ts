import { expect, test } from "@playwright/test"

import { installSyntheticAPI } from "./fixtures"

test("marked transfer survives reload, reuses its receipt and opens the recorded movement", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await installSyntheticAPI(page, "current", { origin: baseURL })
  const writes: unknown[] = []
  let regularWrites = 0
  let recorded = false
  const candidate = {
    id: 90,
    date: "2026-11-02",
    description: "Crédito de otro banco",
    amount: 500,
    currency: "CRC",
    accountName: "Banco B",
    categoryName: "Ahorro",
  }
  await page.route("**/api/transactions/imported-transfer-rows/preview", (route) =>
    route.fulfill({
      json: {
        counterparts: [candidate],
        similar: recorded
          ? [
              {
                ...candidate,
                id: 91,
                date: "2026-11-01",
                amount: -500,
                description: "TRASLADO BANCO A",
              },
            ]
          : [],
      },
    }),
  )
  await page.route("**/api/transactions/imported-transfer-rows", (route) => {
    writes.push(route.request().postDataJSON())
    if (writes.length === 1) return route.abort("failed")
    recorded = true
    return route.fulfill({ json: { id: 91 } })
  })
  await page.route("**/api/transactions", (route) => {
    if (route.request().method() !== "POST") return route.fallback()
    regularWrites++
    return route.fulfill({ status: 201, json: { transaction: { id: 92 } } })
  })
  await page.route("**/api/transactions/91?*", (route) =>
    route.fulfill({
      json: {
        id: 91,
        userId: 1,
        date: "2026-11-01",
        type: "EXPENSE",
        description: "TRASLADO BANCO A",
        importedTransferPending: true,
        importedTransferLink: { state: "none" },
        correction: { available: false, reason: "NO_AUDITED_CORRECTION_FLOW" },
        createdAt: null,
        lines: [
          {
            id: 7,
            accountId: 1,
            envelopeId: 1,
            amount: -500,
            accountName: "Cuenta de prueba",
            categoryName: "Ahorro",
            accountCurrency: "CRC",
            institutionName: "Banco A",
            envelopeActive: true,
          },
        ],
      },
    }),
  )
  const draftText = "01/11/2026\n12:00:00\nTRASLADO BANCO A\n₡500.00\n₡10,000.00"
  const expense = "01/11/2026\n12:00:00\nGASTO NORMAL\n₡25.00\n₡9,975.00"
  const process = async (mixed: boolean) => {
    await page
      .getByLabel("Pegar movimientos", { exact: true })
      .fill(mixed ? draftText + "\n" + expense : draftText)
    await page.getByRole("button", { name: "Procesar movimientos" }).click()
    await page.getByLabel("Seleccionar movimiento 1", { exact: true }).check()
    if (mixed) await page.getByLabel("Seleccionar movimiento 2", { exact: true }).check()
    await page.getByLabel("Cuenta para selección", { exact: true }).selectOption("1")
    await page.getByLabel("Sobre para selección").selectOption("1")
    await page.getByRole("button", { name: "Aplicar a compatibles" }).click()
  }
  const send = async () => {
    await page.getByRole("button", { name: /Revisar importación/ }).click()
    await page.getByRole("button", { name: "Confirmar importación", exact: true }).click()
  }
  await page.goto("/transactions/import")
  await process(true)
  await page.getByRole("button", { name: "Revisar transferencia del movimiento 1" }).click()
  await expect(page.getByText("Crédito de otro banco")).toBeVisible()
  await page.getByRole("button", { name: "Marcar para vincular después" }).click()
  await expect(page.getByText("Transferencia pendiente de vincular", { exact: true })).toBeVisible()
  expect(writes).toHaveLength(0)
  await send()
  await expect(page.getByText("Importado · #92", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Reintentar misma fila" })).toBeVisible()
  await page.reload()
  await expect(page.getByText("Transferencia pendiente de vincular", { exact: true })).toBeVisible()
  await send()
  await expect(page.getByRole("link", { name: "Revisar vínculo #91" })).toBeVisible()
  expect(writes[1]).toEqual(writes[0])
  expect(regularWrites).toBe(1)
  await page.reload()
  await expect(page.getByRole("link", { name: "Revisar vínculo #91" })).toBeVisible()
  await process(false)
  await page.getByRole("button", { name: "Revisar transferencia del movimiento 1" }).click()
  await page.getByRole("link", { name: "Abrir movimiento existente #91" }).click()
  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByText("Transferencia pendiente de vincular", { exact: true }),
  ).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Buscar contraparte" })).toBeVisible()
  expect(writes).toHaveLength(2)
})

test("partial batch retries only the explicitly reviewed rejection and retains an uncertain receipt across reload", async ({
  page,
  baseURL,
}) => {
  await installSyntheticAPI(page, "current", { origin: baseURL })
  const sent: string[] = []
  let rejectedOnce = false
  await page.route("**/api/transactions", async (route) => {
    if (route.request().method() === "GET") return route.fallback()
    const body = route.request().postDataJSON()
    expect(body.date).toBe("2026-11-01")
    expect(body.lines).toHaveLength(1)
    expect(body.lines[0].amount).toBe(-1000.01)
    sent.push(body.description)
    if (body.description === "RECHAZADO" && !rejectedOnce) {
      rejectedOnce = true
      return route.fulfill({ status: 400, json: { error: { code: "VALIDATION_ERROR" } } })
    }
    if (body.description === "INCIERTO") return route.fulfill({ status: 503, json: {} })
    return route.fulfill({ status: 201, json: { id: body.description === "CONFIRMADO" ? 91 : 92 } })
  })
  const text = ["CONFIRMADO", "RECHAZADO", "INCIERTO"]
    .map((name) => `01/11/2026\n12:00:00\n${name}\n₡1,000.01\n₡10,000.00`)
    .join("\n")
  const process = async () => {
    await page.getByLabel("Pegar movimientos", { exact: true }).fill(text)
    await page.getByRole("button", { name: "Procesar movimientos", exact: true }).click()
    for (const index of [1, 2, 3])
      await page.getByLabel(`Seleccionar movimiento ${index}`, { exact: true }).check()
    await page.getByLabel("Cuenta para selección", { exact: true }).selectOption("1")
    await expect(page.getByLabel("Sobre para selección").locator("option")).toHaveCount(4)
    await page.getByLabel("Sobre para selección").selectOption("1")
    await page.getByRole("button", { name: "Aplicar a compatibles", exact: true }).click()
  }
  const confirm = async () => {
    await page.getByRole("button", { name: /Revisar importación/ }).click()
    await page.getByRole("button", { name: "Confirmar importación", exact: true }).click()
  }
  await page.goto("/transactions/import")
  await process()
  await confirm()
  await expect(page.getByText("Importado · #91", { exact: true })).toBeVisible()
  await expect(
    page.getByText("Rechazado: corrige los datos antes de reintentar.", { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText("Resultado incierto: revisa Movimientos.", { exact: true }),
  ).toBeVisible()
  expect(sent).toEqual(["CONFIRMADO", "RECHAZADO", "INCIERTO"])
  // The fixture fixes the clock; explicitly dismiss feedback instead of waiting for its timer.
  await page.getByRole("button", { name: "Cerrar notificación", exact: true }).click()
  await page
    .getByRole("row")
    .filter({ hasText: "RECHAZADO" })
    .getByRole("button", { name: "Revisé Movimientos: autorizar otro intento" })
    .click()
  await confirm()
  await expect(page.getByText("Importado · #92", { exact: true })).toBeVisible()
  expect(sent).toEqual(["CONFIRMADO", "RECHAZADO", "INCIERTO", "RECHAZADO"])
  await page.reload()
  await process()
  await confirm()
  await expect(
    page.getByText("Coincidencia pendiente de revisión: no se envió.", { exact: true }),
  ).toHaveCount(2)
  await expect(
    page.getByText("Resultado incierto: revisa Movimientos antes de decidir.", { exact: true }),
  ).toBeVisible()
  expect(sent).toEqual(["CONFIRMADO", "RECHAZADO", "INCIERTO", "RECHAZADO"])
})

for (const outcome of ["confirmed", "uncertain", "duplicates"] as const)
  test(`batch preserves ${outcome} rows and never resends them automatically`, async ({
    page,
    baseURL,
  }) => {
    await installSyntheticAPI(page, "current", { origin: baseURL })
    let writes = 0
    await page.route("**/api/transactions", async (route) => {
      if (route.request().method() === "GET") return route.fallback()
      expect(route.request().method()).toBe("POST")
      expect(route.request().postDataJSON().lines[0].amount).toBe(-1000)
      writes++
      await route.fulfill(
        outcome === "confirmed" ? { status: 201, json: { id: 99 } } : { status: 503, json: {} },
      )
    })
    await page.goto("/transactions/import")
    await page
      .getByLabel("Pegar movimientos", { exact: true })
      .fill("01/11/2026\n12:00:00\nCOMPRA SINTETICA\n₡1,000.00\n₡10,000.00")
    await page.getByRole("button", { name: "Procesar movimientos", exact: true }).click()
    if (outcome === "duplicates") {
      await page.getByRole("button", { name: "Limpiar", exact: true }).click()
      await page
        .getByLabel("Pegar movimientos", { exact: true })
        .fill(
          "01/11/2026\n12:00:00\nCOMPRA SINTETICA\n₡1,000.00\n₡10,000.00\n01/11/2026\n12:00:00\nCOMPRA SINTETICA\n₡1,000.00\n₡10,000.00",
        )
      await page.getByRole("button", { name: "Procesar movimientos", exact: true }).click()
      await page.getByLabel("Seleccionar movimiento 2", { exact: true }).check()
    }
    await page.getByLabel("Seleccionar movimiento 1", { exact: true }).check()
    await page.getByLabel("Cuenta para selección", { exact: true }).selectOption("1")
    await expect(page.getByLabel("Sobre para selección").locator("option")).toHaveCount(4)
    await page.getByLabel("Sobre para selección").selectOption("1")
    await page.getByRole("button", { name: "Aplicar a compatibles", exact: true }).click()
    await page.getByRole("button", { name: /Revisar importación/ }).click()
    await expect(page.getByRole("region", { name: "Confirmación de importación" })).toContainText(
      outcome === "duplicates" ? "CRC: 2 movimientos" : "CRC: 1 movimientos",
    )
    expect(writes).toBe(0)
    await page.getByRole("button", { name: "Confirmar importación", exact: true }).click()
    if (outcome === "duplicates") {
      await expect(
        page.getByText("Coincidencia pendiente de revisión: no se envió.", { exact: true }),
      ).toHaveCount(2)
      expect(writes).toBe(0)
      return
    }
    await expect(
      page.getByText(
        outcome === "confirmed" ? "Importado · #99" : "Resultado incierto: revisa Movimientos.",
        { exact: true },
      ),
    ).toBeVisible()
    await expect(page.getByRole("button", { name: /Revisar importación/ })).toBeDisabled()
    expect(writes).toBe(1)
    await expect(
      page.getByRole("heading", { name: "Importar movimientos", exact: true }),
    ).toBeVisible()
  })

for (const viewport of [
  { width: 1024, height: 576 },
  { width: 390, height: 600 },
]) {
  test(
    "invalid Grupo Mutual input and recovery at " + viewport.width,
    async ({ page, baseURL }) => {
      await page.setViewportSize(viewport)
      await installSyntheticAPI(page, "current", { origin: baseURL })
      const writes: string[] = []
      page.on("request", (request) => {
        if (request.method() === "POST" && request.url().includes("/api/transactions"))
          writes.push(request.url())
      })
      await page.goto("/transactions/import")
      const input = page.getByLabel("Pegar movimientos", { exact: true })
      const processButton = page.getByRole("button", { name: "Procesar movimientos" })
      const review = page.getByText("Revisión de movimientos", { exact: true })
      await input.fill("prueba no valida")
      await processButton.click()
      const alert = page.getByRole("alert").filter({ hasText: "No pudimos reconocer movimientos" })
      await expect(alert).toBeInViewport({ ratio: 1 })
      await expect(input).toHaveValue("prueba no valida")
      await expect(review).toHaveCount(0)
      await expect(page.getByText(/Errores: 0/)).toHaveCount(0)
      await expect(page.getByRole("button", { name: /Revisar importación/ })).toHaveCount(0)
      await input.fill("01/11/2026\n12:00:00\nGASTO NORMAL\n₡25.00\n₡9,975.00")
      await expect(alert).toHaveCount(0)
      await processButton.click()
      await expect(review).toBeVisible()
      await expect(page.getByText("GASTO NORMAL", { exact: true })).toBeVisible()
      await input.fill("prueba no valida")
      await processButton.click()
      await expect(alert).toBeInViewport({ ratio: 1 })
      await expect(review).toHaveCount(0)
      await page.getByRole("combobox").first().click()
      await page.getByRole("option", { name: "BAC Credomatic" }).click()
      await expect(input).toHaveValue("prueba no valida")
      await input.fill("02/03/2026\t30100000\tCOMERCIAL LA GUARIA\t2,300.00\t0.00\t114,501.92")
      await processButton.click()
      await expect(review).toBeVisible()
      await expect(page.getByRole("table").getByText(/COMERCIAL LA GUARIA/)).toBeVisible()
      await expect(page.getByText("Errores: 0")).toBeVisible()
      expect(writes).toEqual([])
    },
  )
}
