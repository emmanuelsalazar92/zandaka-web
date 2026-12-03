"use client"
import { Archive } from "lucide-react"
import * as React from "react"

import { useContextRead } from "@/components/accounts/hooks/use-context-read"
import { Button } from "@/components/ui/button"
import { Feedback, LoadingState } from "@/components/ui/feedback"
import { formatCurrency } from "@/lib/currency-formatter"
import { getReportHtmlUrl, type ReportSnapshot } from "@/lib/reports-api"

import { formatReportMonth } from "./report-helpers"
import styles from "./reports.module.css"

type Props = { report: ReportSnapshot; archiveBusy?: boolean; onArchive?: () => void }
export function ReportPreviewPanel({ report, archiveBusy = false, onArchive }: Props) {
  const url = getReportHtmlUrl(report.id)
  const load = React.useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      if (!response.ok || !response.headers.get("content-type")?.includes("text/html"))
        throw new Error("Vista no disponible")
      const html = await response.text()
      if (!/<html[\s>]/i.test(html)) throw new Error("Documento incompleto")
      const policy =
        '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src data:; base-uri &#39;none&#39;; form-action &#39;none&#39;">'
      if (!/<head[\s>]/i.test(html)) throw new Error("Documento incompleto")
      return html.replace(/<head(?:\s[^>]*)?>/i, (head) => head + policy)
    },
    [url],
  )
  const preview = useContextRead(url, load)
  const amount = (value: number | null, currency: string) =>
    value === null ? "No disponible" : formatCurrency(value, currency)
  return (
    <div className="min-w-0 space-y-5">
      <section className="min-w-0 space-y-2" aria-labelledby="report-preview-heading">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 id="report-preview-heading" className="font-semibold">
            Vista previa del reporte
          </h2>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Abrir versión HTML
          </a>
        </div>
        {preview.loading && <LoadingState>Cargando documento histórico…</LoadingState>}
        {preview.error && (
          <Feedback tone="error" title="Vista del documento no disponible">
            El PDF y la versión HTML se pueden abrir por separado.
            <div className="mt-2">
              <Button variant="outline" onClick={preview.reload}>
                Reintentar vista
              </Button>
            </div>
          </Feedback>
        )}
        {preview.data && (
          <iframe
            key={url}
            title={`Reporte de ${formatReportMonth(report.reportMonth)}, versión ${report.version}`}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={preview.data}
            className="h-[70vh] min-h-96 w-full rounded-xl border bg-white"
          />
        )}
      </section>
      <details className="rounded-xl border bg-card p-4">
        <summary className="cursor-pointer font-medium">Trazabilidad y notas</summary>
        <p className="mt-3 text-sm text-muted-foreground">
          Saldos al generar el reporte. Mes de referencia.
        </p>
        <dl className={`${styles.facts} mt-4`}>
          <div>
            <dt>Documento</dt>
            <dd>
              {formatReportMonth(report.reportMonth)} · Versión {report.version} · #{report.id}
            </dd>
          </div>
          <div>
            <dt>Saldo consolidado · {report.baseCurrency}</dt>
            <dd>{amount(report.consolidatedAmount, report.baseCurrency)}</dd>
          </div>
          <div>
            <dt>Saldo original · CRC</dt>
            <dd>{amount(report.totalCrc, "CRC")}</dd>
          </div>
          <div>
            <dt>Saldo original · USD</dt>
            <dd>{amount(report.totalUsd, "USD")}</dd>
          </div>
          <div>
            <dt>Conversión conservada</dt>
            <dd>
              {report.exchangeRateUsed === null
                ? "No disponible"
                : report.baseCurrency === "CRC"
                  ? `1 USD = ${amount(report.exchangeRateUsed, "CRC")}`
                  : `1 CRC = ${amount(report.exchangeRateUsed, "USD")}`}
            </dd>
          </div>
          <div>
            <dt>Estado</dt>
            <dd>
              {{ DRAFT: "Borrador", FINALIZED: "Finalizado", ARCHIVED: "Archivado" }[report.status]}
            </dd>
          </div>
          <div>
            <dt>Regla CCSS conservada</dt>
            <dd>
              {report.ccssRuleSetId ? `#${report.ccssRuleSetId}` : "Sin referencia conservada"}
            </dd>
          </div>
          <div>
            <dt>Regla de renta conservada</dt>
            <dd>
              {report.incomeTaxRuleSetId
                ? `#${report.incomeTaxRuleSetId}`
                : "Sin referencia conservada"}
            </dd>
          </div>
          <div>
            <dt>Fecha efectiva de cotización / corte</dt>
            <dd>No conservados como campos independientes.</dd>
          </div>
        </dl>
        {report.notes && <p className="mt-4 whitespace-pre-wrap">{report.notes}</p>}
      </details>
      <Button variant="outline" disabled={archiveBusy} onClick={onArchive}>
        <Archive aria-hidden="true" className="size-4" />
        Archivar
      </Button>
    </div>
  )
}
