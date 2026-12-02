import Link from "next/link"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ReserveReference } from "@/lib/budget-income-reserve"
import { loadMonthStartMovement } from "@/lib/budget-month-start"
import { subscriptionChargeId } from "@/lib/budget-subscriptions"
import { formatIsoDateOnly } from "@/lib/date-only"
import { detailAmount, type TransactionDetail } from "@/lib/transaction-detail"


export type EvidenceKind = "origin" | "transfer" | "fx-debit" | "fx-credit"
const requirements = {
  origin: { title: "Ingreso en USD", type: "INCOME", currency: "USD", negative: false },
  transfer: { title: "Traslado USD a USD", type: "TRANSFER", currency: "USD", negative: true },
  "fx-debit": { title: "Salida en USD", type: "EXPENSE", currency: "USD", negative: true },
  "fx-credit": { title: "Entrada en CRC", type: "INCOME", currency: "CRC", negative: false },
} as const

export function IncomeReserveMovement({
  kind,
  initialId,
  onClose,
  onChoose,
}: {
  kind: EvidenceKind
  initialId?: number
  onClose: () => void
  onChoose: (ref: ReserveReference, credit?: ReserveReference) => void
}) {
  const [query, setQuery] = useState(initialId ? String(initialId) : "")
  const [result, setResult] = useState<TransactionDetail | null>(null)
  const [lineId, setLineId] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const expected = requirements[kind]
  const matches = (transaction: TransactionDetail, line: TransactionDetail["lines"][number]) =>
    transaction.type === expected.type &&
    line.accountCurrency === expected.currency &&
    line.envelopeActive !== null &&
    (expected.negative ? line.amount < 0 : line.amount > 0)
  const credit =
    kind === "transfer" && result?.lines.length === 2
      ? result.lines.find((line) => line.accountCurrency === "USD" && line.amount > 0)
      : undefined
  async function inspect() {
    const id = subscriptionChargeId(query.trim())
    if (!id) return
    setBusy(true)
    setError("")
    try {
      const transaction = await loadMonthStartMovement(id, AbortSignal.timeout(15000))
      const candidates = transaction.lines.filter((line) => matches(transaction, line))
      setResult(transaction)
      setLineId(candidates.length === 1 ? candidates[0].id : undefined)
    } catch {
      setError("No encontramos ese movimiento.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent className="marea-surface max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{expected.title}</DialogTitle>
          <DialogDescription>
            Selecciona la línea de un movimiento registrado en Zandaka.
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">
              {formatIsoDateOnly(result.date)} · {result.description}
            </legend>
            {result.lines.map((line) => (
              <label key={line.id} className="flex items-start gap-2 rounded-xl border p-3 text-sm">
                <input
                  type="radio"
                  name="reserve-movement-line"
                  checked={lineId === line.id}
                  disabled={!matches(result, line)}
                  onChange={() => setLineId(line.id)}
                />
                <span>
                  {line.accountName ?? `Cuenta #${line.accountId}`} ·{" "}
                  {detailAmount(line.amount, line.accountCurrency)}
                </span>
              </label>
            ))}
            {(!result.lines.some((line) => matches(result, line)) ||
              (kind === "transfer" && !credit)) && (
              <p className="text-sm text-muted-foreground">
                El movimiento no coincide con este paso.
              </p>
            )}
          </fieldset>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="reserve-movement-id">ID del movimiento</Label>
            <Input
              id="reserve-movement-id"
              value={query}
              disabled={busy}
              inputMode="numeric"
              onChange={(event) => setQuery(event.target.value)}
            />
            <Link
              href="/transactions"
              target="_blank"
              rel="noopener"
              className="text-sm text-primary underline"
            >
              Buscar en Movimientos
            </Link>
            {error && (
              <p role="alert" className="text-sm">
                {error}
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cerrar
          </Button>
          {result ? (
            <>
              <Button variant="ghost" onClick={() => setResult(null)}>
                Cambiar movimiento
              </Button>
              <Button
                disabled={!lineId || (kind === "transfer" && !credit)}
                onClick={() => {
                  if (lineId)
                    onChoose(
                      { transactionId: result.id, lineId },
                      credit && { transactionId: result.id, lineId: credit.id },
                    )
                }}
              >
                Elegir línea
              </Button>
            </>
          ) : (
            <Button
              disabled={busy || !subscriptionChargeId(query.trim())}
              onClick={() => void inspect()}
            >
              Consultar movimiento
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
