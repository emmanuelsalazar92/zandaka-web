"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Feedback, LoadingState } from "@/components/ui/feedback"
import {
  loadIncomeReserve,
  saveIncomeReserve,
  type ReserveAnnotation,
  type ReserveData,
  type ReserveReference,
} from "@/lib/budget-income-reserve"
import { PlanApiError } from "@/lib/budget-plan-api"
import { formatPlanMoney as money } from "@/lib/budget-plan-view"
import { dashboardMonthLabel } from "@/lib/dashboard-period"
import { formatIsoDateOnly } from "@/lib/date-only"

import { IncomeReserveMovement, type EvidenceKind } from "./income-reserve-movement"
import { AmountField } from "./plan-fields"

type Event = ReserveAnnotation["events"][number]
const emptyRef = { transactionId: 0, lineId: 0 }
const amountOk = (value: string) =>
  /^(?:0|[1-9][0-9]{0,12})(?:\.[0-9]{1,2})?$/.test(value) && Number(value) > 0
type Picker = {
  kind: EvidenceKind
  initialId?: number
  choose: (ref: ReserveReference, credit?: ReserveReference) => void
}
const movementHref = (ref: ReserveReference) => `/transactions?movementId=${ref.transactionId}`

export function IncomeReserve({ planId }: { planId: string }) {
  const [request, setRequest] = useState(0)
  const [loaded, setLoaded] = useState<{ request: number; data: ReserveData | null } | null>(null)
  const [draft, setDraft] = useState<ReserveAnnotation[]>([])
  const [picker, setPicker] = useState<Picker | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [uncertain, setUncertain] = useState(false)
  const [updated, setUpdated] = useState(false)
  const data = loaded?.request === request ? loaded.data : null
  useEffect(() => {
    const controller = new AbortController()
    loadIncomeReserve(planId, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return
        setDraft(data.annotations)
        setLoaded({ request, data })
      },
      () => {
        if (!controller.signal.aborted) setLoaded({ request, data: null })
      },
    )
    return () => controller.abort()
  }, [planId, request])

  function reload() {
    setError("")
    setUncertain(false)
    setUpdated(false)
    setRequest((value) => value + 1)
  }
  function patch(index: number, change: Partial<ReserveAnnotation>) {
    setDraft((rows) => rows.map((entry, i) => (i === index ? { ...entry, ...change } : entry)))
  }
  async function save() {
    if (!data) return
    setBusy(true)
    setError("")
    setUpdated(false)
    try {
      const result = await saveIncomeReserve(data, draft)
      setLoaded({ request, data: result })
      setDraft(result.annotations)
      setUncertain(false)
      setUpdated(true)
    } catch (cause) {
      const pending = cause instanceof PlanApiError && cause.uncertain
      setUncertain(pending)
      setError(
        pending
          ? "Resultado por confirmar. Consulta o reintenta el mismo guardado."
          : cause instanceof PlanApiError && cause.code === "VALIDATION_ERROR"
            ? (cause.details.find((detail) => detail.field === "annotations")?.detail ??
              "Revisa los movimientos y los importes.")
            : "No pudimos guardar. Actualiza la reserva y revisa los datos.",
      )
    } finally {
      setBusy(false)
    }
  }

  const dirty = data !== null && JSON.stringify(data.annotations) !== JSON.stringify(draft)
  const ready = draft.every(
    (row) =>
      amountOk(row.amount) &&
      row.events.every(
        (event) => amountOk(event.amount) && event.debit.lineId > 0 && event.credit.lineId > 0,
      ),
  )
  const locked = busy || uncertain
  return (
    <div className="marea-surface min-w-0 space-y-6 rounded-2xl bg-background p-3 wrap-anywhere sm:p-5">
      <PageHeader title="Reserva de ingresos">
        <Button variant="outline" asChild>
          <Link href={`/budgets/plans/${planId}`}>Volver al presupuesto</Link>
        </Button>
      </PageHeader>
      {loaded?.request !== request ? (
        <LoadingState>Consultando la reserva…</LoadingState>
      ) : !data ? (
        <Feedback tone="warning" title="Reserva no disponible">
          <Button variant="outline" onClick={reload}>
            Volver a consultar
          </Button>
        </Feedback>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-4 rounded-xl border bg-card p-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Mes de cobro</dt>
              <dd className="font-semibold">
                {data.incomeMonth ? dashboardMonthLabel(data.incomeMonth) : "Por definir"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Mes destino</dt>
              <dd className="font-semibold">{dashboardMonthLabel(data.month)}</dd>
            </div>
          </dl>
          {error && (
            <Feedback tone="warning" title="Revisa la reserva">
              <p>{error}</p>
              <Button variant="outline" disabled={busy} onClick={reload}>
                Consultar reserva guardada
              </Button>
            </Feedback>
          )}
          {updated && !dirty && (
            <p role="status" className="text-sm">
              Reserva guardada.
            </p>
          )}
          {data.traces === null && (
            <Feedback tone="warning" title="Evidencia por verificar">
              Revisa los movimientos vinculados.
            </Feedback>
          )}
          {!data.incomeMonth && (
            <p className="text-sm">
              Indica el mes de cobro en el presupuesto para vincular ingresos.
            </p>
          )}
          {draft.length === 0 && data.incomeMonth && (
            <p className="text-sm text-muted-foreground">
              Vincula una quincena o un ingreso en USD.
            </p>
          )}
          <ul className="divide-y border-y">
            {draft.map((row, index) => {
              const trace = data.traces?.find((item) => item.lineId === row.origin.lineId)
              const replaceEvent = (i: number, change: Partial<Event>) =>
                patch(index, {
                  events: row.events.map((event, j) => (i === j ? { ...event, ...change } : event)),
                })
              return (
                <li key={row.origin.lineId} className="space-y-4 py-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">
                        {trace?.description || `Ingreso #${row.origin.transactionId}`}
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {trace &&
                          `${trace.originAccount ?? "Cuenta por verificar"} · ${formatIsoDateOnly(trace.date)} · `}
                        <Link href={movementHref(row.origin)} className="text-primary underline">
                          Ver ingreso
                        </Link>
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      disabled={locked}
                      onClick={() =>
                        setDraft((rows) =>
                          rows.filter((item) => item.origin.lineId !== row.origin.lineId),
                        )
                      }
                      aria-label={`Quitar anotación del ingreso ${row.origin.transactionId}`}
                    >
                      Quitar anotación
                    </Button>
                  </div>
                  <fieldset disabled={locked} className="min-w-0 space-y-4">
                    <div className="max-w-xs">
                      <AmountField
                        label={`Importe reservado USD · ingreso ${index + 1}`}
                        value={row.amount}
                        onChange={(amount) => patch(index, { amount })}
                      />
                    </div>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={row.locationUnverified}
                        onChange={(event) =>
                          patch(index, { locationUnverified: event.target.checked })
                        }
                      />
                      Ubicación por verificar
                    </label>
                    {row.events.length > 0 && (
                      <ol className="space-y-2">
                        {row.events.map((event, step) => (
                          <li key={step} className="space-y-2 rounded-xl border p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="font-medium">
                                {event.kind === "transfer"
                                  ? "Traslado USD"
                                  : "Conversión USD a CRC"}
                              </h3>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  patch(index, { events: row.events.filter((_, i) => i !== step) })
                                }
                                aria-label={`Quitar paso ${step + 1} del ingreso ${index + 1}`}
                              >
                                Quitar paso
                              </Button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              {event.kind === "transfer" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setPicker({
                                      kind: "transfer",
                                      initialId: event.debit.transactionId,
                                      choose: (debit, credit) =>
                                        replaceEvent(step, { debit, credit: credit ?? emptyRef }),
                                    })
                                  }
                                >
                                  {event.debit.transactionId
                                    ? `Traslado #${event.debit.transactionId}`
                                    : "Elegir traslado"}
                                </Button>
                              ) : (
                                (["debit", "credit"] as const).map((side) => (
                                  <Button
                                    key={side}
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      setPicker({
                                        kind: side === "debit" ? "fx-debit" : "fx-credit",
                                        initialId: event[side].transactionId,
                                        choose: (ref) => replaceEvent(step, { [side]: ref }),
                                      })
                                    }
                                  >
                                    {side === "debit" ? "Salida USD" : "Entrada CRC"}
                                    {event[side].transactionId
                                      ? ` #${event[side].transactionId}`
                                      : ""}
                                  </Button>
                                ))
                              )}
                            </div>
                            <div className="max-w-xs">
                              <AmountField
                                label={`USD del paso ${step + 1} · ingreso ${index + 1}`}
                                value={event.amount}
                                onChange={(amount) => replaceEvent(step, { amount })}
                              />
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {(["transfer", "fx"] as const).map((kind) => (
                        <Button
                          key={kind}
                          variant="outline"
                          size="sm"
                          disabled={row.events.length >= 30}
                          onClick={() =>
                            patch(index, {
                              events: [
                                ...row.events,
                                { kind, debit: emptyRef, credit: emptyRef, amount: "" },
                              ],
                            })
                          }
                        >
                          {kind === "transfer" ? "Añadir traslado" : "Añadir conversión"}
                        </Button>
                      ))}
                    </div>
                  </fieldset>
                  {trace && !dirty && (
                    <div className="space-y-2 rounded-xl bg-card p-3 text-sm">
                      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <div>
                          <dt className="text-muted-foreground">Aún reservado</dt>
                          <dd className="font-semibold">{money(trace.remaining)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Convertido</dt>
                          <dd className="font-semibold">{money(trace.converted)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Libre para reservar</dt>
                          <dd className="font-semibold">{money(trace.free)}</dd>
                        </div>
                      </dl>
                      <p>
                        {trace.locations === null
                          ? "Ubicación por verificar"
                          : trace.locations
                              .map(
                                ({ accountName, accountId, amount }) =>
                                  `${accountName ?? `Cuenta #${accountId}`} · ${money(amount)}`,
                              )
                              .join(" / ")}
                      </p>
                      <p className="text-muted-foreground">Disponibilidad bancaria: desconocida.</p>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={locked || !data.incomeMonth || draft.length >= 24}
              onClick={() =>
                setPicker({
                  kind: "origin",
                  choose: (origin) => {
                    if (draft.some((item) => item.origin.lineId === origin.lineId)) {
                      setError("Ese ingreso ya está en este mes.")
                      return
                    }
                    setDraft((rows) => [
                      ...rows,
                      { origin, amount: "", events: [], locationUnverified: false },
                    ])
                  },
                })
              }
            >
              Vincular ingreso
            </Button>
            <Button disabled={busy || !dirty || !ready} onClick={() => void save()}>
              {uncertain ? "Reintentar guardado" : "Guardar reserva"}
            </Button>
          </div>
        </>
      )}
      {picker && (
        <IncomeReserveMovement
          kind={picker.kind}
          initialId={picker.initialId}
          onClose={() => setPicker(null)}
          onChoose={(ref, credit) => {
            picker.choose(ref, credit)
            setPicker(null)
          }}
        />
      )}
    </div>
  )
}
