"use client"

import { Ellipsis, FileStack, Plus } from "lucide-react"
import * as React from "react"

import { PageHeader } from "@/components/page-header"
import { GenerateReportDialog } from "@/components/reports/generate-report-dialog"
import { ReportDetails } from "@/components/reports/report-details"
import {
  formatReportMonth,
  groupSnapshotsByMonth,
  selectDefaultSnapshot,
} from "@/components/reports/report-helpers"
import { ReportPreviewPanel } from "@/components/reports/report-preview-panel"
import { ReportSelection } from "@/components/reports/report-selection"
import styles from "@/components/reports/reports.module.css"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Feedback, LoadingState } from "@/components/ui/feedback"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/use-toast"
import { formatCurrency } from "@/lib/currency-formatter"
import {
  archiveReportSnapshot,
  fetchReportSnapshots,
  generateReportSnapshot,
  type ReportSnapshot,
} from "@/lib/reports-api"
import {
  createExchangeRate,
  fetchExchangeRateByDate,
  fetchExchangeRates,
  fetchUserSettings,
  type ExchangeRate,
} from "@/lib/settings-api"

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

const resolveMonthEndDate = (reportMonth: string) => {
  const [year, month] = reportMonth.split("-").map((value) => Number.parseInt(value, 10))
  if (!Number.isInteger(year) || !Number.isInteger(month)) {
    throw new Error("Elige un mes válido para el reporte.")
  }

  const monthEnd = new Date(Date.UTC(year, month, 0))
  const today = new Date()
  const todayUtc = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
  const resolvedDate = monthEnd.getTime() > todayUtc.getTime() ? todayUtc : monthEnd
  const resolvedYear = resolvedDate.getUTCFullYear()
  const resolvedMonth = String(resolvedDate.getUTCMonth() + 1).padStart(2, "0")
  const resolvedDay = String(resolvedDate.getUTCDate()).padStart(2, "0")
  return `${resolvedYear}-${resolvedMonth}-${resolvedDay}`
}

const findStoredMonthEndRate = (
  rates: ExchangeRate[],
  baseCurrency: string,
  effectiveDate: string,
) => {
  const targetPair =
    baseCurrency === "CRC"
      ? { fromCurrency: "USD", toCurrency: "CRC" }
      : { fromCurrency: "CRC", toCurrency: "USD" }

  return (
    rates.find(
      (rate) =>
        rate.effectiveDate === effectiveDate &&
        rate.fromCurrency === targetPair.fromCurrency &&
        rate.toCurrency === targetPair.toCurrency,
    ) ?? null
  )
}

export function ReportsContent() {
  const reviewNotice = React.useRef<(() => void) | null>(null)
  const generateLock = React.useRef(false)
  const archiveLock = React.useRef(false)
  const menuTrigger = React.useRef<HTMLButtonElement>(null)
  const generateTrigger = React.useRef<HTMLButtonElement>(null)
  const openingDialog = React.useRef(false)
  const [generationReview, setGenerationReview] = React.useState<string | null>(null)
  const [archiveReview, setArchiveReview] = React.useState<string | null>(null)
  const [confirmation, setConfirmation] = React.useState<string | null>(null)
  const [comparisonId, setComparisonId] = React.useState("")
  const [reviewDialog, setReviewDialog] = React.useState<"comparison" | "details" | null>(null)
  const [generationReady, setGenerationReady] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [{ reports, selectedReportId, selectionNotice }, setArchive] = React.useState<{
    reports: ReportSnapshot[]
    selectedReportId: number | null
    selectionNotice?: string
  }>({ reports: [], selectedReportId: null })
  const [archiveUnavailable, setArchiveUnavailable] = React.useState(false)
  const [baseCurrency, setBaseCurrency] = React.useState("CRC")
  const [exchangeRates, setExchangeRates] = React.useState<
    Awaited<ReturnType<typeof fetchExchangeRates>>
  >([])
  const [isGenerateOpen, setIsGenerateOpen] = React.useState(false)
  const [generating, setGenerating] = React.useState(false)
  const [archiveBusy, setArchiveBusy] = React.useState(false)
  const [isArchiveDialogOpen, setIsArchiveDialogOpen] = React.useState(false)

  const readReports = React.useCallback(() => {
    return Promise.allSettled([
      fetchReportSnapshots(),
      fetchUserSettings(),
      fetchExchangeRates(),
    ] as const)
      .then(([snapshots, profile, rates]) => {
        if (snapshots.status === "rejected") throw snapshots.reason
        const snapshotData = snapshots.value
        setGenerationReview(null)
        reviewNotice.current?.()
        reviewNotice.current = null
        setArchiveReview(null)
        setArchiveUnavailable(false)
        const ready = profile.status === "fulfilled" && rates.status === "fulfilled"
        setGenerationReady(ready)
        if (profile.status === "fulfilled") setBaseCurrency(profile.value.baseCurrency)
        if (rates.status === "fulfilled") setExchangeRates(rates.value)
        if (!ready)
          setError(
            "Puedes consultar el historial. Actualiza para verificar perfil y cotizaciones antes de generar otra versión.",
          )

        setArchive((current) => {
          const previous = current.reports.find((report) => report.id === current.selectedReportId)
          const preserved = snapshotData.find((report) => report.id === current.selectedReportId)
          const next =
            preserved ??
            selectDefaultSnapshot(
              snapshotData.filter((report) => report.reportMonth === previous?.reportMonth),
            ) ??
            selectDefaultSnapshot(snapshotData)
          return {
            reports: snapshotData,
            selectedReportId: next?.id ?? null,
            selectionNotice:
              previous && !preserved
                ? next
                  ? `La versión anterior ya no está disponible. Mostramos ${formatReportMonth(next.reportMonth)}, versión ${next.version}.`
                  : "La versión anterior ya no está disponible. El archivo quedó vacío."
                : undefined,
          }
        })
      })
      .catch((cause) => {
        setArchiveUnavailable(true)
        setError(messageOf(cause, "No pudimos cargar los reportes. Vuelve a intentar."))
      })
      .finally(() => {
        setLoading(false)
      })
  }, [])

  const loadReports = React.useCallback(() => {
    setLoading(true)
    setGenerationReady(false)
    setError(null)
    return readReports()
  }, [readReports])

  React.useEffect(() => {
    void readReports()
  }, [readReports])

  const groupedReports = React.useMemo(() => groupSnapshotsByMonth(reports), [reports])

  const selectedReport = React.useMemo(
    () => reports.find((report) => report.id === selectedReportId) ?? null,
    [reports, selectedReportId],
  )
  const comparisonVersions =
    groupedReports
      .find((group) => group.reportMonth === selectedReport?.reportMonth)
      ?.items.filter((report) => report.id !== selectedReport?.id) ?? []
  const comparedReport =
    comparisonVersions.find((report) => String(report.id) === comparisonId) ?? comparisonVersions[0]
  const returnToMenu = (event: Event) => {
    event.preventDefault()
    menuTrigger.current?.focus()
  }

  const handleGenerate = async (input: {
    reportMonth: string
    baseCurrency: string
    rateMode: "auto" | "stored" | "manual"
    exchangeRateId: number | null
    usdToCrcRate: number | null
    notes: string | null
  }) => {
    if (generateLock.current || generationReview || !generationReady) return
    generateLock.current = true
    setConfirmation(null)
    try {
      setGenerating(true)
      let payload = { ...input }

      if (input.rateMode === "auto") {
        const effectiveDate = resolveMonthEndDate(input.reportMonth)
        let storedRate = findStoredMonthEndRate(exchangeRates, input.baseCurrency, effectiveDate)

        if (!storedRate) {
          const resolvedRate = await fetchExchangeRateByDate(effectiveDate)
          const rateValue = input.baseCurrency === "CRC" ? resolvedRate.compra : resolvedRate.venta

          storedRate = await createExchangeRate({
            fromCurrency: input.baseCurrency === "CRC" ? "USD" : "CRC",
            toCurrency: input.baseCurrency === "CRC" ? "CRC" : "USD",
            rate: rateValue,
            effectiveDate,
          })

          setExchangeRates((current) => {
            const duplicate = findStoredMonthEndRate(current, input.baseCurrency, effectiveDate)
            return duplicate ? current : [storedRate as ExchangeRate, ...current]
          })
        }

        payload = {
          ...payload,
          rateMode: "stored",
          exchangeRateId: storedRate.id,
          usdToCrcRate: input.baseCurrency === "CRC" ? null : input.usdToCrcRate,
        }
      }

      const created = await generateReportSnapshot(payload)
      const refreshed = await fetchReportSnapshots()
      setArchive({ reports: refreshed, selectedReportId: created.id })
      setIsGenerateOpen(false)
      setConfirmation(
        `Versión ${created.reportMonth} v${created.version} guardada. Puedes consultarla o descargarla.`,
      )
      toast({
        title: "Reporte generado",
        description: `Versión ${created.reportMonth} v${created.version} está lista.`,
      })
    } catch (cause) {
      setGenerationReview(
        "No pudimos confirmar la generación. Conservamos tus datos; cierra este diálogo y actualiza el archivo antes de repetir.",
      )
      reviewNotice.current = toast({
        title: "Generación por revisar",
        description: messageOf(
          cause,
          "No pudimos guardar el reporte. Revisa los datos y vuelve a intentar.",
        ),
        variant: "destructive",
      }).dismiss
    } finally {
      generateLock.current = false
      setGenerating(false)
    }
  }

  const handleArchive = async () => {
    if (!selectedReport || archiveLock.current || archiveReview) return
    archiveLock.current = true
    setConfirmation(null)

    try {
      setArchiveBusy(true)
      await archiveReportSnapshot(selectedReport.id)
      const refreshed = await fetchReportSnapshots()
      const nextSelected =
        selectDefaultSnapshot(
          refreshed.filter((report) => report.reportMonth === selectedReport.reportMonth),
        ) ?? selectDefaultSnapshot(refreshed)
      setArchive({
        reports: refreshed,
        selectedReportId: nextSelected?.id ?? null,
        selectionNotice: nextSelected
          ? `Mostramos ${formatReportMonth(nextSelected.reportMonth)}, versión ${nextSelected.version}.`
          : "El archivo quedó vacío.",
      })
      setIsArchiveDialogOpen(false)
      setConfirmation(
        `Versión ${selectedReport.reportMonth} v${selectedReport.version} archivada. Sus datos históricos se conservan.`,
      )
      toast({
        title: "Reporte archivado",
        description: `Versión ${selectedReport.reportMonth} v${selectedReport.version} se archivó.`,
      })
    } catch (cause) {
      setArchiveReview(
        "No pudimos confirmar el archivado. Cierra este diálogo y actualiza el archivo antes de repetir.",
      )
      reviewNotice.current = toast({
        title: "Archivado por revisar",
        description: messageOf(cause, "No pudimos archivar el reporte. Vuelve a intentar."),
        variant: "destructive",
      }).dismiss
    } finally {
      archiveLock.current = false
      setArchiveBusy(false)
    }
  }

  return (
    <div
      className={`marea-surface min-w-0 space-y-6 rounded-2xl bg-background p-3 sm:p-5 ${styles.page}`}
    >
      <PageHeader title={<>Reportes</>} actionsLabel="Acciones de reportes">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuTrigger}
              variant="outline"
              aria-label="Más acciones de reportes"
              title="Más acciones de reportes"
            >
              <Ellipsis aria-hidden="true" className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              if (openingDialog.current) {
                event.preventDefault()
                openingDialog.current = false
              }
            }}
          >
            <DropdownMenuItem
              className="min-h-11"
              disabled={loading || generating || archiveBusy}
              onSelect={() => void loadReports()}
            >
              Actualizar archivo
            </DropdownMenuItem>
            {comparisonVersions.length > 0 && (
              <DropdownMenuItem
                className="min-h-11"
                onSelect={() => {
                  openingDialog.current = true
                  setComparisonId("")
                  setReviewDialog("comparison")
                }}
              >
                Comparar versiones
              </DropdownMenuItem>
            )}
            {selectedReport && (
              <>
                <DropdownMenuItem
                  className="min-h-11"
                  onSelect={() => {
                    openingDialog.current = true
                    setReviewDialog("details")
                  }}
                >
                  Trazabilidad y notas
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="min-h-11"
                  variant="destructive"
                  disabled={loading || generating || archiveBusy || !!archiveReview}
                  onSelect={() => {
                    openingDialog.current = true
                    setIsArchiveDialogOpen(true)
                  }}
                >
                  Archivar
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          ref={generateTrigger}
          type="button"
          disabled={!generationReady || loading || generating || !!generationReview}
          onClick={() => setIsGenerateOpen(true)}
        >
          <Plus className="h-4 w-4" />
          Generar reporte
        </Button>
      </PageHeader>

      <p role="status" className="sr-only">
        {selectionNotice}
      </p>
      {confirmation && (
        <Feedback tone="success" title="Operación confirmada">
          {confirmation}
        </Feedback>
      )}
      {generationReview && (
        <Feedback tone="warning" title="Generación por revisar">
          {generationReview}
        </Feedback>
      )}
      {archiveReview && (
        <Feedback tone="warning" title="Archivado por revisar">
          {archiveReview}
        </Feedback>
      )}
      {loading && <LoadingState>Consultando archivo de reportes…</LoadingState>}
      {error ? (
        <Alert>
          <AlertTitle>Consulta de reportes</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading && reports.length === 0 ? (
        <div aria-hidden="true" className="space-y-4">
          <Skeleton className="h-11 w-full max-w-56 rounded-xl" />
          <Skeleton className="h-96 w-full rounded-xl" />
        </div>
      ) : archiveUnavailable && reports.length === 0 ? (
        <p role="status">No se pudo verificar el archivo. Reintenta la consulta.</p>
      ) : reports.length === 0 ? (
        <Empty className="rounded-2xl border border-dashed bg-card p-3 md:p-5">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileStack />
            </EmptyMedia>
            <EmptyTitle>Todavía no hay reportes</EmptyTitle>
            <EmptyDescription>
              Genera tu primera versión de saldos para consultarla y descargarla aquí.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              type="button"
              disabled={!generationReady || !!generationReview}
              className="flex-wrap"
              onClick={() => setIsGenerateOpen(true)}
            >
              <Plus className="h-4 w-4" />
              Generar mi primer reporte
            </Button>
          </EmptyContent>
        </Empty>
      ) : selectedReport ? (
        <section aria-label="Versión histórica seleccionada" className="min-w-0 space-y-3">
          <ReportSelection
            groups={groupedReports}
            report={selectedReport}
            onSelect={(id) => {
              setArchive((current) => ({
                ...current,
                selectedReportId: id,
                selectionNotice: undefined,
              }))
              setComparisonId("")
            }}
          />
          <ReportPreviewPanel report={selectedReport} />
        </section>
      ) : null}

      <Dialog
        open={reviewDialog !== null}
        onOpenChange={(open) => {
          if (!open) setReviewDialog(null)
        }}
      >
        <DialogContent className="sm:max-w-2xl" onCloseAutoFocus={returnToMenu}>
          <DialogHeader>
            <DialogTitle>
              {reviewDialog === "details" ? "Trazabilidad y notas" : "Comparación de versiones"}
            </DialogTitle>
            <DialogDescription>
              {reviewDialog === "details"
                ? "Saldos capturados al generar el reporte. El mes es de referencia."
                : selectedReport && formatReportMonth(selectedReport.reportMonth)}
            </DialogDescription>
          </DialogHeader>
          {reviewDialog === "details" && selectedReport && (
            <ReportDetails report={selectedReport} />
          )}
          {reviewDialog === "comparison" && selectedReport && comparedReport && (
            <div className="min-w-0 space-y-3">
              <label htmlFor="compare-report" className="font-medium">
                Comparar con otra versión del mismo mes
              </label>
              <select
                id="compare-report"
                className="min-h-11 w-full rounded-xl border bg-card p-2"
                value={comparedReport.id}
                onChange={(event) => setComparisonId(event.target.value)}
              >
                {comparisonVersions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {formatReportMonth(row.reportMonth)} · v{row.version} · {row.baseCurrency}
                  </option>
                ))}
              </select>
              <div className={`${styles.context} grid gap-4 wrap-anywhere sm:grid-cols-2`}>
                {[selectedReport, comparedReport].map((row) => (
                  <div key={row.id}>
                    <h2 className="font-semibold">
                      Versión {row.version} · #{row.id}
                    </h2>
                    <p>Original CRC: {formatCurrency(row.totalCrc, "CRC")}</p>
                    <p>Original USD: {formatCurrency(row.totalUsd, "USD")}</p>
                    <p>
                      Consolidado {row.baseCurrency}:{" "}
                      {row.consolidatedAmount === null
                        ? "No disponible"
                        : formatCurrency(row.consolidatedAmount, row.baseCurrency)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Volver al reporte</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <GenerateReportDialog
        open={isGenerateOpen}
        onOpenChange={setIsGenerateOpen}
        baseCurrency={baseCurrency}
        exchangeRates={exchangeRates}
        generating={generating}
        reviewMessage={generationReview}
        onSubmit={handleGenerate}
        onReturnFocus={() => {
          const trigger = generateTrigger.current
          if (trigger && !trigger.disabled) trigger.focus()
          else menuTrigger.current?.focus()
        }}
      />

      <AlertDialog
        open={isArchiveDialogOpen}
        onOpenChange={(open) => {
          if (!archiveBusy) setIsArchiveDialogOpen(open)
        }}
      >
        <AlertDialogContent onCloseAutoFocus={returnToMenu}>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Archivar el reporte?</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedReport
                ? `Se archivará ${selectedReport.reportMonth} v${selectedReport.version} del historial principal, conservando los datos capturados.`
                : "El reporte dejará de aparecer en el historial principal. Su información se conservará."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {archiveReview && (
            <Feedback tone="warning" title="Archivado por revisar">
              {archiveReview}
            </Feedback>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={archiveBusy}>Cancelar</AlertDialogCancel>
            <Button
              loading={archiveBusy}
              onClick={() => void handleArchive()}
              disabled={archiveBusy || !!archiveReview}
            >
              Archivar reporte
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
