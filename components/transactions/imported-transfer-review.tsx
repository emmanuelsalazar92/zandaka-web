"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Feedback, LoadingState } from "@/components/ui/feedback"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  confirmTransfer,
  searchTransferCandidates,
  TransferRequestError,
  unlinkTransfer,
  type TransferCandidate,
  type TransferCandidates,
  type TransferSide,
} from "@/lib/imported-transfer-api"
import { detailAmount } from "@/lib/transaction-detail"
import { formatTransactionFullDate } from "@/lib/transaction-timeline"

type Outcome = "linked" | "unlinked"
type Actions = {
  onCancel: () => void
  onRefresh: () => void
  onSaved: (outcome: Outcome) => void
  onBusy: (busy: boolean) => void
}
type Summary = Pick<TransferSide, "id" | "date" | "description" | "amount" | "currency"> &
  Partial<Pick<TransferSide, "accountName" | "categoryName">>

function MovementSummary({ movement }: { movement: Summary }) {
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <p className="font-medium [overflow-wrap:anywhere]">
        {movement.description || "Movimiento sin descripción"}
      </p>
      <p className="text-muted-foreground">
        #{movement.id} · {formatTransactionFullDate(movement.date)}
      </p>
      {(movement.accountName || movement.categoryName) && (
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          {[movement.accountName, movement.categoryName].filter(Boolean).join(" · ")}
        </p>
      )}
      <p className="font-semibold tabular-nums">
        {detailAmount(movement.amount, movement.currency)}
      </p>
    </div>
  )
}

function TransferReview({
  outcome,
  outflow,
  inflow,
  save,
  actions,
  children,
}: {
  outcome: Outcome
  outflow: Summary
  inflow: Summary
  save: () => Promise<void>
  actions: Actions
  children?: React.ReactNode
}) {
  const heading = React.useRef<HTMLHeadingElement>(null)
  const pending = React.useRef(false)
  const [busy, setBusy] = React.useState(false)
  const [failure, setFailure] = React.useState<"conflict" | "uncertain" | "rejected" | null>(null)
  React.useEffect(() => heading.current?.focus(), [])
  const submit = async () => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    actions.onBusy(true)
    setFailure(null)
    try {
      await save()
      actions.onSaved(outcome)
    } catch (error) {
      const status = error instanceof TransferRequestError ? error.status : null
      setFailure(
        status === 409 || status === 404
          ? "conflict"
          : status !== null && status < 500
            ? "rejected"
            : "uncertain",
      )
    } finally {
      pending.current = false
      setBusy(false)
      actions.onBusy(false)
    }
  }

  const linking = outcome === "linked"
  return (
    <section aria-labelledby="transfer-review-heading" className="min-w-0 space-y-4">
      <h3
        id="transfer-review-heading"
        ref={heading}
        tabIndex={-1}
        className="text-base font-semibold"
      >
        {linking ? "Revisar transferencia" : "Desvincular transferencia"}
      </h3>
      <div className="grid gap-4 divide-border sm:grid-cols-2">
        <div className="min-w-0 border-t pt-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Salida</p>
          <MovementSummary movement={outflow} />
        </div>
        <div className="min-w-0 border-t pt-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Entrada</p>
          <MovementSummary movement={inflow} />
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {linking
          ? "El traslado quedará fuera de los ingresos y gastos operativos. Se conservan los saldos y ambos registros."
          : "La salida volverá a contar como gasto y la entrada como ingreso. Se conservan los saldos y ambos registros."}
      </p>
      {failure && (
        <Feedback
          tone="warning"
          title={failure === "uncertain" ? "Resultado por verificar" : "Actualiza el movimiento"}
        >
          {failure === "uncertain"
            ? "Puedes reintentar la misma solicitud o actualizar la ficha para consultar su estado."
            : "El movimiento cambió o ya está en uso. Actualiza la ficha antes de continuar."}
        </Feedback>
      )}
      <div className="flex flex-wrap gap-2">
        {children}
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={failure ? actions.onRefresh : actions.onCancel}
        >
          {failure ? "Actualizar ficha" : "Cancelar"}
        </Button>
        {(!failure || failure === "uncertain") && (
          <Button type="button" disabled={busy} onClick={() => void submit()}>
            {busy
              ? "Guardando…"
              : failure === "uncertain"
                ? "Reintentar"
                : linking
                  ? "Confirmar vínculo"
                  : "Confirmar desvinculación"}
          </Button>
        )}
      </div>
    </section>
  )
}

export function UnlinkTransferReview({
  link,
  userId,
  actions,
}: {
  link: { id: number; outflow: Summary; inflow: Summary }
  userId: number
  actions: Actions
}) {
  return (
    <TransferReview
      outcome="unlinked"
      outflow={link.outflow}
      inflow={link.inflow}
      save={() => unlinkTransfer(link.id, userId)}
      actions={actions}
    />
  )
}

type Filters = { q: string; days: number; page: number }
type Result =
  | { filters: Filters; data: TransferCandidates }
  | { filters: Filters; error: number | null }

export function TransferCandidatePicker({
  movementId,
  userId,
  actions,
  onInspect,
}: {
  movementId: number
  userId: number
  actions: Actions
  onInspect: (id: number, trigger: HTMLButtonElement) => void
}) {
  const [filters, setFilters] = React.useState<Filters>({ q: "", days: 5, page: 1 })
  const [text, setText] = React.useState("")
  const [days, setDays] = React.useState("5")
  const [result, setResult] = React.useState<Result>()
  const [selection, setSelection] = React.useState<TransferCandidate | null>(null)
  const queryInput = React.useRef<HTMLInputElement>(null)
  const selectedButton = React.useRef<HTMLButtonElement | null>(null)
  React.useEffect(() => queryInput.current?.focus(), [])
  React.useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
    void searchTransferCandidates(movementId, userId, filters, signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ filters, data })
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setResult({ filters, error: error instanceof TransferRequestError ? error.status : null })
      },
    )
    return () => controller.abort()
  }, [movementId, userId, filters])

  const current = result?.filters === filters ? result : null
  const candidatePage = current && "data" in current ? current.data : null
  function changePage(page: number) {
    setFilters({ ...filters, page })
  }

  const selected = selection && candidatePage
  const anchor = candidatePage?.anchor
  return (
    <div className="min-w-0 space-y-4">
      <div hidden={Boolean(selected)} className="space-y-4">
        <form
          aria-label="Buscar contrapartes"
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            setFilters({ q: text.trim(), days: Number(days), page: 1 })
          }}
        >
          <div className="min-w-0 space-y-1">
            <Label htmlFor="transfer-query">Descripción, referencia o ID</Label>
            <Input
              id="transfer-query"
              ref={queryInput}
              value={text}
              maxLength={100}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="transfer-days">Días antes y después</Label>
            <Input
              id="transfer-days"
              type="number"
              min={0}
              max={30}
              required
              value={days}
              onChange={(event) => setDays(event.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            Buscar
          </Button>
        </form>
        {!current && <LoadingState>Buscando contrapartes…</LoadingState>}
        {current && "error" in current && (
          <Feedback
            tone="warning"
            title="Contrapartes no disponibles"
            action={
              <Button
                variant="outline"
                onClick={current.error === 409 ? actions.onRefresh : () => changePage(filters.page)}
              >
                {current.error === 409 ? "Actualizar ficha" : "Reintentar búsqueda"}
              </Button>
            }
          >
            {current.error === 409
              ? "El movimiento ya está vinculado o respalda un presupuesto."
              : "No pudimos completar la consulta."}
          </Feedback>
        )}
        {candidatePage && (
          <>
            <p role="status" className="text-sm text-muted-foreground">
              {candidatePage.items.length
                ? `Página ${candidatePage.page} · ${candidatePage.items.length} resultados`
                : "No hay coincidencias. Prueba con otro rango o texto."}
            </p>
            <ul className="divide-y border-y">
              {candidatePage.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-label={`Revisar movimiento ${item.id}: ${item.description}`}
                    className="block w-full rounded-sm px-2 py-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={(event) => {
                      selectedButton.current = event.currentTarget
                      setSelection(item)
                    }}
                  >
                    <MovementSummary movement={item} />
                  </button>
                </li>
              ))}
            </ul>
            {(filters.page > 1 || candidatePage.hasNext) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={filters.page === 1}
                  onClick={() => changePage(filters.page - 1)}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  disabled={!candidatePage.hasNext}
                  onClick={() => changePage(filters.page + 1)}
                >
                  Siguiente
                </Button>
              </div>
            )}
          </>
        )}
        <Button type="button" variant="ghost" onClick={actions.onCancel}>
          Volver a la ficha
        </Button>
      </div>
      {selection && anchor && (
        <TransferReview
          outcome="linked"
          outflow={anchor.type === "EXPENSE" ? anchor : selection}
          inflow={anchor.type === "INCOME" ? anchor : selection}
          save={() =>
            confirmTransfer({
              userId,
              outflowId: anchor.type === "EXPENSE" ? anchor.id : selection.id,
              inflowId: anchor.type === "INCOME" ? anchor.id : selection.id,
              previousLinkId: selection.previousLinkId,
            })
          }
          actions={{
            ...actions,
            onCancel: () => {
              setSelection(null)
              requestAnimationFrame(() => selectedButton.current?.focus())
            },
          }}
        >
          <Button
            type="button"
            variant="outline"
            onClick={(event) => onInspect(selection.id, event.currentTarget)}
          >
            Ver ficha de la contraparte
          </Button>
        </TransferReview>
      )}
    </div>
  )
}
