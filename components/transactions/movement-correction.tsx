"use client"

import * as React from "react"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Feedback } from "@/components/ui/feedback"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatAccountingTimestamp, formatIsoDateOnly } from "@/lib/date-only"
import { subtractMoney } from "@/lib/money"
import { detailAmount, type TransactionDetail } from "@/lib/transaction-detail"
import { secureUuid } from "@/lib/uuid"

const id = z.number().int().positive().safe()
const previewSchema = z.object({
  transactionId: id,
  requestId: z.uuid(),
  confirmation: z.string().regex(/^[a-f0-9]{64}$/),
  actor: z.string().min(1),
  reason: z.string().min(1),
  date: z.iso.date(),
  before: z.string(),
  after: z.string(),
  effects: z
    .array(
      z.object({
        lineId: id,
        accountId: id,
        envelopeId: id,
        currency: z.enum(["USD", "CRC"]),
        before: z.number(),
        after: z.number(),
        delta: z.number(),
      }),
    )
    .min(1)
    .max(2),
})
const receiptSchema = previewSchema.extend({ appliedAt: z.iso.datetime() })
type Preview = z.infer<typeof previewSchema>
type Receipt = z.infer<typeof receiptSchema>
const messages: Record<string, string> = {
  REFERENCED: "Este movimiento tiene vínculos o referencias protegidas.",
  RECONCILED: "Una conciliación cubre la fecha del movimiento.",
  STALE: "El movimiento cambió. Vuelve a abrir la ficha.",
  CONFLICT: "La solicitud ya se usó. Revisa el historial de correcciones.",
  INVALID_INPUT: "Revisa el importe, la descripción y el motivo.",
  INVALID_AMOUNT: "El importe debe ser mayor que cero y tener hasta dos decimales.",
  UNSUPPORTED: "La distribución o las cuentas de este movimiento no admiten correcciones.",
  NO_CHANGE: "Cambia la descripción o el importe.",
  NOT_READY: "Las correcciones no están habilitadas.",
}
class Rejected extends Error {}
function Impact({ value, detail }: { value: Preview; detail: TransactionDetail }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="font-semibold">
        {value.actor} · {formatIsoDateOnly(value.date)}
      </p>
      <p>Motivo · {value.reason}</p>
      {value.before !== value.after && (
        <p>
          Descripción · {value.before || "Sin descripción"} → {value.after}
        </p>
      )}
      {value.effects.map((e) => {
        const line = detail.lines.find((l) => l.id === e.lineId)
        return (
          <div key={e.lineId} className="border-t pt-2">
            <p>
              {line?.accountName} · {line?.categoryName}
            </p>
            <p className="font-semibold tabular-nums">
              {detailAmount(e.before, e.currency)} → {detailAmount(e.after, e.currency)}
            </p>
            <p>Cambio · {detailAmount(e.delta, e.currency)}</p>
          </div>
        )
      })}
    </div>
  )
}

export function MovementCorrection({
  detail,
  revision,
  onSaved,
}: {
  detail: TransactionDetail
  revision: number
  onSaved: () => void
}) {
  const [open, setOpen] = React.useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Correcciones{revision > 0 ? " · Ver historial" : ""}</Button>
      </DialogTrigger>
      {open && (
        <CorrectionForm
          detail={detail}
          revision={revision}
          onSaved={onSaved}
          close={() => setOpen(false)}
        />
      )}
    </Dialog>
  )
}

function CorrectionForm({
  detail,
  revision,
  onSaved,
  close,
}: {
  detail: TransactionDetail
  revision: number
  onSaved: () => void
  close: () => void
}) {
  const [historyAttempt, setHistoryAttempt] = React.useState(0)
  const [history, setHistory] = React.useState<Receipt[] | null>(null)
  const [description, setDescription] = React.useState(detail.description)
  const [amount, setAmount] = React.useState(String(Math.abs(detail.lines[0]?.amount ?? 0)))
  const [reason, setReason] = React.useState("")
  const [preview, setPreview] = React.useState<Preview | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const [uncertain, setUncertain] = React.useState(false)
  const notice = React.useRef<HTMLDivElement>(null)
  const lock = React.useRef(false)
  const active = React.useRef(true)
  React.useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  React.useEffect(() => {
    if (!busy && (error || preview)) notice.current?.focus()
  }, [busy, error, preview])
  const path = "/api/transactions/" + detail.id + "/corrections"
  React.useEffect(() => {
    const controller = new AbortController()
    async function loadHistory() {
      try {
        const response = await fetch(path, {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        })
        if (!response.ok) throw new Error()
        const records = receiptSchema.array().parse(await response.json())
        if (records.some((r) => r.transactionId !== detail.id)) throw new Error()
        if (!controller.signal.aborted) setHistory(records)
      } catch {
        if (!controller.signal.aborted) setError("No se pudo consultar el historial.")
      }
    }
    void loadHistory()
    return () => controller.abort()
  }, [path, detail.id, historyAttempt])
  const blocked =
    detail.type === "ADJUSTMENT" ||
    detail.importedTransferLink?.state === "linked" ||
    detail.importedTransferPending ||
    detail.lines.length !== (detail.type === "TRANSFER" ? 2 : 1)
  async function run(action: "preview" | "confirm") {
    if (lock.current || !history) return
    lock.current = true
    setBusy(true)
    setError("")
    try {
      const change = {
        requestId: preview?.requestId ?? secureUuid(),
        revision,
        description: description.trim(),
        amount: amount.trim(),
        reason: reason.trim(),
      }
      const response = await fetch(path + "/" + action, {
        method: "POST",
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "confirm" ? { ...change, confirmation: preview?.confirmation } : change,
        ),
      })
      const result = await response.json()
      if (!active.current) return
      if (!response.ok) {
        if (response.status < 500 && Object.hasOwn(messages, result?.code))
          throw new Rejected(messages[result.code])
        throw new Error()
      }
      const value = (action === "confirm" ? receiptSchema : previewSchema).parse(result)
      if (
        value.transactionId !== detail.id ||
        value.requestId !== change.requestId ||
        value.date !== detail.date ||
        value.before !== detail.description ||
        value.after !== change.description ||
        value.reason !== change.reason ||
        value.effects.length !== detail.lines.length ||
        new Set(value.effects.map((e) => e.lineId)).size !== detail.lines.length ||
        !value.effects.every((e) =>
          detail.lines.some(
            (l) =>
              l.id === e.lineId &&
              l.accountId === e.accountId &&
              l.envelopeId === e.envelopeId &&
              l.accountCurrency === e.currency &&
              l.amount === e.before &&
              e.delta === subtractMoney(e.after, e.before) &&
              Math.sign(e.after) === Math.sign(e.before) &&
              Math.abs(e.after) === Number(change.amount),
          ),
        )
      )
        throw new Error()
      if (action === "preview") setPreview(value)
      else {
        if (JSON.stringify(previewSchema.parse(value)) !== JSON.stringify(preview))
          throw new Error()
        onSaved()
      }
    } catch (cause) {
      if (!active.current) return
      if (action === "confirm" && (uncertain || !(cause instanceof Rejected))) {
        setUncertain(true)
        setError(
          "Resultado por confirmar. Reintenta la misma solicitud o vuelve a consultar el historial.",
        )
      } else {
        setError(cause instanceof Rejected ? cause.message : "No se pudo verificar la respuesta.")
        if (action === "confirm") setPreview(null)
      }
    } finally {
      lock.current = false
      if (active.current) setBusy(false)
    }
  }
  return (
    <DialogContent
      className="marea-surface p-4"
      showCloseButton={!busy}
      onEscapeKeyDown={(e) => {
        if (busy) e.preventDefault()
      }}
      onInteractOutside={(e) => {
        if (busy) e.preventDefault()
      }}
    >
      <DialogHeader>
        <DialogTitle>Correcciones · #{detail.id}</DialogTitle>
        <DialogDescription>
          {preview ? "Revisa el impacto antes de confirmar." : detail.description}
        </DialogDescription>
      </DialogHeader>
      <div
        ref={notice}
        tabIndex={-1}
        className="space-y-3 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
      >
        {error && <Feedback tone="error" title={error} />}
        {preview && (
          <>
            <Impact detail={detail} value={preview} />
            <p className="text-sm">
              Se actualizan los saldos y el seguimiento del presupuesto. Los reportes publicados se
              conservan.
            </p>
          </>
        )}
      </div>
      {!history
        ? !error && <p role="status">Consultando historial…</p>
        : !preview && (
            <>
              {history.length > 0 && (
                <details>
                  <summary className="cursor-pointer font-semibold">
                    Historial ({history.length})
                  </summary>
                  {history.map((r) => (
                    <article className="mt-4 space-y-2" key={r.requestId}>
                      <h3>{formatAccountingTimestamp(r.appliedAt)}</h3>
                      <Impact detail={detail} value={r} />
                    </article>
                  ))}
                </details>
              )}
              {blocked ? (
                <p>Este movimiento no admite correcciones directas.</p>
              ) : (
                <fieldset disabled={busy} className="min-w-0 space-y-3">
                  <Label htmlFor="correction-description">Descripción</Label>
                  <Input
                    id="correction-description"
                    value={description}
                    maxLength={1000}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                  <Label htmlFor="correction-amount">
                    Importe sin signo · {detail.lines[0]?.accountCurrency}
                  </Label>
                  <Input
                    id="correction-amount"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <Label htmlFor="correction-reason">Motivo de la corrección</Label>
                  <Input
                    required
                    id="correction-reason"
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </fieldset>
              )}
            </>
          )}
      <DialogFooter>
        <Button
          variant="outline"
          disabled={busy}
          onClick={preview && !uncertain ? () => setPreview(null) : close}
        >
          {preview && !uncertain ? "Volver" : "Cerrar correcciones"}
        </Button>
        {!history
          ? error && (
              <Button
                onClick={() => {
                  setError("")
                  setHistoryAttempt((n) => n + 1)
                }}
              >
                Reintentar
              </Button>
            )
          : !blocked && (
              <Button
                disabled={busy || !reason.trim() || !description.trim() || !amount.trim()}
                onClick={() => void run(preview ? "confirm" : "preview")}
              >
                {uncertain
                  ? "Reintentar la misma solicitud"
                  : preview
                    ? "Confirmar corrección"
                    : "Revisar impacto"}
              </Button>
            )}
      </DialogFooter>
    </DialogContent>
  )
}
