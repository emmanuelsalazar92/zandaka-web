"use client"

import Link from "next/link"
import * as React from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Feedback, LoadingState } from "@/components/ui/feedback"
import type { ParsedTransaction } from "@/lib/bank-import"
import { formatIsoDateOnly } from "@/lib/date-only"
import {
  importMovementHref,
  previewTransferRow,
  type TransferImportPreview,
} from "@/lib/import-transfer-row"
import { detailAmount } from "@/lib/transaction-detail"

export function TransferImportReview({
  row,
  userId,
  onClose,
  onMark,
  onExisting,
  returnFocus,
}: {
  row: ParsedTransaction
  userId: number
  onClose: () => void
  onMark: (allowSimilar: boolean) => void
  onExisting: (movementId: number) => void
  returnFocus: React.RefObject<HTMLButtonElement | null>
}) {
  const [preview, setPreview] = React.useState<TransferImportPreview | "error" | null>(null)
  const [attempt, setAttempt] = React.useState(0)
  React.useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
    void previewTransferRow(row, userId, signal).then(
      (result) => {
        if (!controller.signal.aborted) setPreview(result)
      },
      () => {
        if (!controller.signal.aborted) setPreview("error")
      },
    )
    return () => controller.abort()
  }, [row, userId, attempt])
  const renderRow = (item: TransferImportPreview["counterparts"][number]) => (
    <>
      <p className="font-medium [overflow-wrap:anywhere]">
        {item.description || "Movimiento sin descripción"}
      </p>
      <p className="text-sm text-muted-foreground">
        #{item.id} · {formatIsoDateOnly(item.date)} · {detailAmount(item.amount, item.currency)}
      </p>
      <p className="text-sm text-muted-foreground">
        {[item.accountName, item.categoryName].filter(Boolean).join(" · ")}
      </p>
    </>
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        className="marea-surface min-w-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>Revisar posible transferencia</DialogTitle>
          <DialogDescription>
            {formatIsoDateOnly(row.date)} · {detailAmount(row.amount, row.currency)}
          </DialogDescription>
        </DialogHeader>
        {!preview && <LoadingState>Consultando movimientos…</LoadingState>}
        {preview === "error" && (
          <Feedback tone="warning" title="Consulta no disponible">
            <Button
              variant="outline"
              onClick={() => {
                setPreview(null)
                setAttempt((value) => value + 1)
              }}
            >
              Reintentar consulta
            </Button>
          </Feedback>
        )}
        {preview && preview !== "error" && (
          <>
            {preview.similar.length > 0 && (
              <section aria-label="Movimientos similares en esta cuenta">
                <h3 className="font-medium">¿Ya está registrado?</h3>
                <ul className="divide-y">
                  {preview.similar.map((item) => (
                    <li key={item.id} className="min-w-0 space-y-2 py-2">
                      {renderRow(item)}
                      <Button asChild variant="outline" onClick={() => onExisting(item.id)}>
                        <Link href={importMovementHref(item.id)}>
                          Abrir movimiento existente #{item.id}
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section aria-label="Contrapartes posibles">
              <h3 className="font-medium">Contrapartes posibles</h3>
              {preview.counterparts.length ? (
                <ul className="divide-y">
                  {preview.counterparts.map((item) => (
                    <li key={item.id} className="py-2">
                      {renderRow(item)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No hay coincidencias en los cinco días anteriores o posteriores.
                </p>
              )}
            </section>
          </>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={!preview}
            onClick={() =>
              onMark(Boolean(preview && preview !== "error" && preview.similar.length))
            }
          >
            {preview && preview !== "error" && preview.similar.length
              ? "Registrar como distinto"
              : "Marcar para vincular después"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
