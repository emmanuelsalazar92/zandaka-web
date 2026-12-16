import { expect, test, type APIRequestContext, type Page } from "@playwright/test"

function statement(accounts: [number, number], debitDate: string, creditDate: string) {
  return {
    debit: {
      account: accounts[0],
      type: "EXPENSE",
      label: "Salida por canal A",
      text: `${debitDate}\n12:00:00\nSalida por canal A\n₡-500.00\n₡1,000.00`,
    },
    credit: {
      account: accounts[1],
      type: "INCOME",
      label: "CC204 Abono por canal B",
      text: `${creditDate}\tCC204\tAbono por canal B\t0.00\t500.00\t500.00`,
    },
  }
}

type StatementRow = ReturnType<typeof statement>["debit" | "credit"]

async function read(request: APIRequestContext, path: string) {
  const response = await request.get(path)
  expect(response.status(), path).toBe(200)
  return response.json()
}

async function openImportReview(page: Page, row: StatementRow) {
  await page.goto("/transactions/import")
  if (row.type === "INCOME") {
    await page.getByRole("combobox").filter({ hasText: "Grupo Mutual" }).click()
    await page.getByRole("option", { name: "BAC Credomatic" }).click()
  }
  await page.getByLabel("Pegar movimientos", { exact: true }).fill(row.text)
  await page.getByRole("button", { name: "Procesar movimientos" }).click()
  await page.getByLabel("Seleccionar movimiento 1", { exact: true }).check()
  await page.getByLabel("Cuenta para selección", { exact: true }).selectOption(String(row.account))
  await page.getByLabel("Sobre para selección").selectOption(String(row.account))
  await page.getByLabel("Tipo para selección").selectOption(row.type)
  await page.getByRole("button", { name: "Aplicar a compatibles" }).click()
  await page.getByRole("button", { name: "Revisar transferencia del movimiento 1" }).click()
}

async function importMarkedRow(
  page: Page,
  { label }: StatementRow,
  counterpart?: string,
  recoverReceipt = false,
) {
  if (counterpart) {
    await expect(page.getByRole("region", { name: "Contrapartes posibles" })).toContainText(
      counterpart,
    )
  } else {
    await expect(page.getByText(/No hay coincidencias/)).toBeVisible()
  }
  await page.getByRole("button", { name: "Marcar para vincular después" }).click()
  const submit = async () => {
    await page.getByRole("button", { name: /Revisar importación/ }).click()
    await page.getByRole("button", { name: "Confirmar importación", exact: true }).click()
  }
  const route = "**/api/transactions/imported-transfer-rows"
  const writes = recoverReceipt ? await dropFirstResponse(page, route) : []
  await submit()
  if (recoverReceipt) {
    await expect(page.getByRole("button", { name: "Reintentar misma fila" })).toBeVisible()
    await page.reload()
    await expect(
      page.getByText("Transferencia pendiente de vincular", { exact: true }),
    ).toBeVisible()
    await submit()
  }
  const receipt = page
    .getByRole("row")
    .filter({ hasText: label })
    .getByText(/^Importado · #\d+$/)
  await expect(receipt).toBeVisible()
  if (recoverReceipt) {
    expect(writes).toHaveLength(2)
    expect(writes[1]).toEqual(writes[0])
    await page.unroute(route)
  }
  return Number((await receipt.innerText()).split("#")[1])
}

async function dropFirstResponse(page: Page, pattern: string) {
  const bodies: unknown[] = []
  await page.route(pattern, async (route) => {
    bodies.push(route.request().postDataJSON())
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    if (bodies.length === 1) await route.abort("failed")
    else await route.fulfill({ response })
  })
  return bodies
}

async function confirmInDetail(page: Page, candidateId: number, ambiguous = false) {
  const search = page.getByRole("button", { name: "Buscar contraparte" })
  await search.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByLabel("Descripción, referencia o ID")).toBeFocused()
  if (ambiguous) {
    const choices = page.getByRole("button", { name: /^Revisar movimiento \d+:/ })
    await expect(choices).toHaveCount(2)
    await expect(choices.filter({ hasText: "Otra salida por el mismo importe" })).toHaveCount(1)
  }
  await page
    .getByRole("button", { name: new RegExp(`^Revisar movimiento ${candidateId}:`) })
    .click()
  await page.getByRole("button", { name: "Confirmar vínculo", exact: true }).click()
}

const cases = [
  {
    theme: "light",
    accounts: [1, 2] as [number, number],
    debitDate: "31/01/2026",
    creditDate: "01/02/2026",
    cutoff: "2026-02-01",
    month: "2026-01",
  },
  {
    theme: "dark",
    accounts: [3, 4] as [number, number],
    debitDate: "10/04/2026",
    creditDate: "10/04/2026",
    cutoff: "2026-04-10",
    month: "2026-04",
  },
] as const

for (const scenario of cases) {
  test(`real transfer workflow at 390 px in ${scenario.theme}`, async ({
    page,
    request,
    baseURL,
  }) => {
    test.setTimeout(90_000)
    expect(await read(request, "/api/__transfer_acceptance")).toEqual({ synthetic: true })
    await page.emulateMedia({ colorScheme: scenario.theme })
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === baseURL
        ? route.continue()
        : route.abort("blockedbyclient"),
    )
    const { debit, credit } = statement(scenario.accounts, scenario.debitDate, scenario.creditDate)
    const debitFirst = scenario.theme === "light"
    const first = debitFirst ? debit : credit
    const second = debitFirst ? credit : debit
    const expectedTotals = async (date: string = scenario.cutoff) =>
      Promise.all(
        scenario.accounts.map(
          async (accountId) =>
            (
              await read(
                request,
                `/api/reconciliations/accounts/${accountId}/expected-total?date=${date}`,
              )
            ).expectedTotal,
        ),
      )
    const accountRows = (accountId: number, type = "ALL") =>
      read(request, `/api/transactions?userId=1&accountId=${accountId}&type=${type}`)
    const count = async () =>
      Promise.all(scenario.accounts.map(async (id) => (await accountRows(id)).meta.totalItems))
    expect(await expectedTotals()).toEqual([1500, 0])
    const initialCount = await count()
    const generated = await request.post("/api/reports/generate", {
      data: { user_id: 1, report_month: scenario.month, usd_to_crc_rate: 500 },
    })
    expect(generated.status()).toBe(201)
    const snapshotPath = `/api/reports/${(await generated.json()).data.id}`
    const originalSnapshot = await read(request, snapshotPath)
    const originalHtml = await (await request.get(`${snapshotPath}/html`)).text()
    const downloadPdf = async () => {
      const response = await request.get(`${snapshotPath}/pdf`, { timeout: 30_000 })
      expect(response.status()).toBe(200)
      expect(response.headers()["content-type"]).toContain("application/pdf")
      const pdf = (await response.body()).toString("latin1")
      expect(pdf.startsWith("%PDF-")).toBe(true)
      return pdf.replace(/(\/(?:CreationDate|ModDate)\s*\()D:[^)]*/g, "$1D:timestamp")
    }
    const historicalPdf = debitFirst ? await downloadPdf() : null

    await openImportReview(page, first)
    // The April credit has one pre-existing candidate, intentionally distinct from the desired debit.
    const firstId = await importMarkedRow(
      page,
      first,
      debitFirst ? undefined : "Otra salida por el mismo importe",
      !debitFirst,
    )
    await openImportReview(page, second)
    const secondId = await importMarkedRow(page, second, first.label)
    expect(await count()).toEqual(initialCount.map((item) => item + 1))
    const debitId = debitFirst ? firstId : secondId
    const creditId = debitFirst ? secondId : firstId
    await page.getByRole("link", { name: `Revisar vínculo #${creditId}` }).click()
    await expect(
      page.getByRole("dialog").getByText("Transferencia pendiente de vincular"),
    ).toBeVisible()

    if (!debitFirst) {
      const bodies = await dropFirstResponse(page, "**/api/transactions/imported-transfer-links")
      await confirmInDetail(page, debitId, true)
      await expect(page.getByText("Resultado por verificar")).toBeVisible()
      await page.getByRole("button", { name: "Reintentar", exact: true }).click()
      await expect(
        page.getByRole("heading", { name: `Contraparte · Movimiento #${debitId}` }),
      ).toBeVisible()
      expect(bodies).toHaveLength(2)
      expect(bodies[1]).toEqual(bodies[0])
      await page.unroute("**/api/transactions/imported-transfer-links")
    } else {
      await confirmInDetail(page, debitId)
    }
    await expect(
      page.getByRole("heading", { name: `Contraparte · Movimiento #${debitId}` }),
    ).toBeVisible()
    expect(await expectedTotals()).toEqual([1000, 500])
    if (debitFirst) {
      expect(await expectedTotals("2026-01-31")).toEqual([1000, 0])
      expect(
        await read(request, "/api/reports/monthly-expenses?month=2026-01&type=EXPENSE"),
      ).toEqual([])
    }
    expect((await accountRows(scenario.accounts[0], "EXPENSE")).meta.totalItems).toBe(0)
    expect((await accountRows(scenario.accounts[1], "INCOME")).meta.totalItems).toBe(0)
    expect((await accountRows(scenario.accounts[1], "TRANSFER")).data[0].id).toBe(creditId)
    expect(await count()).toEqual(initialCount.map((item) => item + 1))
    expect(await read(request, snapshotPath)).toEqual(originalSnapshot)
    expect(await (await request.get(`${snapshotPath}/html`)).text()).toBe(originalHtml)
    if (historicalPdf !== null) expect(await downloadPdf()).toBe(historicalPdf)
    expect((await request.get(`/api/transactions/${creditId}?userId=2`)).status()).toBe(404)
    expect(
      (
        await request.get(
          `/api/transactions/${creditId}/imported-transfer-candidates?userId=1&days=31`,
        )
      ).status(),
    ).toBe(400)

    await page.getByRole("button", { name: "Desvincular", exact: true }).click()
    await page.getByRole("button", { name: "Confirmar desvinculación" }).click()
    await expect(page.getByText("Transferencia desvinculada", { exact: true })).toBeVisible()
    expect(await expectedTotals()).toEqual([1000, 500])
    expect((await accountRows(scenario.accounts[0], "EXPENSE")).data[0].id).toBe(debitId)
    expect((await accountRows(scenario.accounts[1], "INCOME")).data[0].id).toBe(creditId)
    if (!debitFirst) {
      const candidates = await read(
        request,
        `/api/transactions/${creditId}/imported-transfer-candidates?userId=1`,
      )
      expect(candidates.items).toHaveLength(2)
      expect(
        candidates.items.map((item: { amount: number; currency: string }) => [
          item.amount,
          item.currency,
        ]),
      ).toEqual([
        [-500, "CRC"],
        [-500, "CRC"],
      ])
      expect(candidates.items.map((item: { id: number }) => item.id)).toContain(debitId)
    }
    await page.getByRole("button", { name: "Volver al historial" }).click()
    await page.getByRole("button", { name: `Ver detalle del movimiento ${debitId}` }).click()
    await confirmInDetail(page, creditId)
    await expect(
      page.getByRole("heading", { name: `Contraparte · Movimiento #${creditId}` }),
    ).toBeVisible()

    for (const [row, id] of [
      [debit, debitId],
      [credit, creditId],
    ] as const) {
      await openImportReview(page, row)
      await page.getByRole("link", { name: `Abrir movimiento existente #${id}` }).click()
      await expect(
        page.getByRole("dialog").getByText(`Movimiento #${id} · Consulta del registro completo.`),
      ).toBeVisible()
    }
    expect(await count()).toEqual(initialCount.map((item) => item + 1))
    expect(await expectedTotals()).toEqual([1000, 500])
  })
}
