"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { PageHeader } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Feedback, LoadingState } from "@/components/ui/feedback"
import { loadBudgetClose, type BudgetClose } from "@/lib/budget-plan-close"
import { formatPlanMoney as money } from "@/lib/budget-plan-view"
import { dashboardMonthLabel } from "@/lib/dashboard-period"
import { formatAccountingTimestamp, formatIsoDateOnly } from "@/lib/date-only"

const reconciliationLabels = {
  open: "Conciliación abierta",
  missing: "Sin conciliación al corte",
  unverified: "Saldo conciliado por verificar",
  balanced: "Conciliada",
}
const differenceLabels = {
  unverified: "Importe por verificar",
  unassigned: "Falta asignar",
  overspent: "Exceso sobre el plan",
  unplanned: "Gasto sin plan",
}

function expenseLink(data: BudgetClose, row: { accountId: number; envelopeId: number }) {
  return `/transactions?${new URLSearchParams({
    source: "budget-tracking",
    month: data.month,
    accountId: String(row.accountId),
    accountEnvelopeId: String(row.envelopeId),
    cutoff: data.cutoff ?? data.to,
    closePlan: data.planId,
  })}`
}

export function BudgetPlanClose({ planId }: { planId: string }) {
  const [request, setRequest] = useState(0)
  const [result, setResult] = useState<{ request: number; data: BudgetClose | null } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadBudgetClose(planId, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ request, data })
      },
      () => {
        if (!controller.signal.aborted) setResult({ request, data: null })
      },
    )
    return () => controller.abort()
  }, [planId, request])
  const data = result?.request === request ? result.data : null
  const recs = data?.reconciliations?.filter((row) => row.status !== "balanced")
  const differences = data?.differences
  const needsVerification =
    !data?.balances ||
    !data.reconciliations?.length ||
    !differences ||
    differences.unverified ||
    differences.rows.some((row) => row.kind === "unverified") ||
    (recs ?? []).some((row) => row.status === "unverified")
  const hasPending = !!(
    recs?.length ||
    differences?.rows.length ||
    differences?.unmappedCount ||
    differences?.planIncomplete
  )
  const status =
    data?.state === "future"
      ? "Mes aún no iniciado"
      : needsVerification
        ? "Por verificar"
        : data?.state === "in-progress"
          ? "Mes en curso"
          : hasPending
            ? "Con pendientes"
            : "Al día"

  return (
    <div className="marea-surface min-w-0 space-y-6 rounded-2xl bg-background p-3 wrap-anywhere sm:p-5">
      <PageHeader title="Cierre mensual">
        <Button variant="outline" asChild>
          <Link href={`/budgets/plans/${planId}`}>Volver al presupuesto</Link>
        </Button>
        <Button
          variant="outline"
          disabled={result?.request !== request}
          onClick={() => setRequest((value) => value + 1)}
        >
          Actualizar revisión
        </Button>
      </PageHeader>
      {result?.request !== request ? (
        <LoadingState>Consultando el cierre…</LoadingState>
      ) : !data ? (
        <Feedback tone="warning" title="Cierre por verificar">
          <p>La revisión no está disponible.</p>
        </Feedback>
      ) : (
        <>
          <section aria-labelledby="close-month" className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="close-month" className="text-xl font-semibold">
                {dashboardMonthLabel(data.month)}
              </h2>
              <Badge variant={status === "Al día" ? "secondary" : "outline"}>{status}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {formatIsoDateOnly(data.from)} al {formatIsoDateOnly(data.to)}
              {data.cutoff && ` · Corte contable ${formatIsoDateOnly(data.cutoff)}`}
              {" · Revisado "}
              {formatAccountingTimestamp(data.reviewedAt)}
            </p>
          </section>
          {data.cutoff && (
            <>
              <section
                aria-labelledby="close-balances"
                className="space-y-3 rounded-xl border bg-card p-4"
              >
                <h2 id="close-balances" className="font-semibold">
                  Saldo a conservar
                </h2>
                <p className="text-sm text-muted-foreground">
                  Libro al corte · Cuentas activas en CRC y USD
                </p>
                {!data.balances ? (
                  <p>Por verificar</p>
                ) : data.balances.totals.length === 0 ? (
                  <p>Sin cuentas incluidas al corte.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-5">
                      {data.balances.totals.map(({ currency, amount }) => (
                        <strong key={currency} className="text-lg tabular-nums">
                          {money(amount, currency)}
                        </strong>
                      ))}
                    </div>
                    {data.balances.envelopes.length > 0 && (
                      <details className="text-sm">
                        <summary className="cursor-pointer font-medium">
                          Ver saldos por sobre
                        </summary>
                        <ul className="mt-2 divide-y">
                          {data.balances.envelopes.map((row) => (
                            <li
                              key={row.envelopeId}
                              className="flex flex-wrap justify-between gap-2 py-2"
                            >
                              <span>
                                {row.categoryName} · {row.accountName}
                              </span>
                              <strong className="tabular-nums">
                                {money(row.amount, row.currency)}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </>
                )}
              </section>
              <section aria-labelledby="close-reconciliation" className="space-y-3">
                <h2 id="close-reconciliation" className="font-semibold">
                  Conciliaciones pendientes
                </h2>
                {!recs ? (
                  <p className="text-sm">Por verificar</p>
                ) : recs.length === 0 ? (
                  <p className="text-sm">
                    {data.reconciliations?.length
                      ? "Sin conciliaciones pendientes."
                      : "Sin cuentas incluidas al corte."}
                  </p>
                ) : (
                  <ul className="divide-y border-y">
                    {recs.map((row) => {
                      const query = new URLSearchParams({
                        source: "budget-close",
                        accountId: String(row.id),
                        cutoff: data.cutoff!,
                        closePlan: data.planId,
                      })
                      if (row.status !== "missing" && row.reconciliationId)
                        query.set("reconciliationId", String(row.reconciliationId))
                      return (
                        <li
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3"
                        >
                          <div>
                            <p className="font-medium">
                              {row.name} · {row.currency}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {reconciliationLabels[row.status]}
                            </p>
                          </div>
                          <Link
                            className="text-sm text-primary underline"
                            aria-label={`Revisar conciliación de ${row.name}`}
                            href={`/reconciliation?${query}`}
                          >
                            Revisar
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
              <section aria-labelledby="close-differences" className="space-y-3">
                <h2 id="close-differences" className="font-semibold">
                  Diferencias en sobres
                </h2>
                {!differences ? (
                  <p className="text-sm">Por verificar</p>
                ) : (
                  <>
                    {differences.unverified && (
                      <p className="text-sm">Recibo de asignación por verificar.</p>
                    )}
                    {(differences.unmappedCount > 0 || differences.planIncomplete) && (
                      <Link
                        className="text-sm text-primary underline"
                        href={`/budgets/plans/${planId}`}
                      >
                        {differences.unmappedCount > 0
                          ? `Revisar destinos pendientes · ${differences.unmappedCount}`
                          : "Completar el plan"}
                      </Link>
                    )}
                    {differences.rows.length === 0 &&
                      !differences.unverified &&
                      !differences.unmappedCount &&
                      !differences.planIncomplete && (
                        <p className="text-sm">Sin diferencias pendientes.</p>
                      )}
                    {differences.rows.length > 0 && (
                      <ul className="divide-y border-y">
                        {differences.rows.map((row) => (
                          <li
                            key={`${row.envelopeId}.${row.kind}`}
                            className="flex flex-wrap items-center justify-between gap-2 py-3"
                          >
                            <div>
                              <p className="font-medium">
                                {row.categoryName} · {row.accountName}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                {differenceLabels[row.kind]}
                                {row.amount === null ? "" : ` · ${money(row.amount, row.currency)}`}
                              </p>
                            </div>
                            <Link
                              className="text-sm text-primary underline"
                              href={expenseLink(data, row)}
                              aria-label={`Ver gastos de ${row.categoryName} para revisar: ${differenceLabels[row.kind]}`}
                            >
                              Ver gastos
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
