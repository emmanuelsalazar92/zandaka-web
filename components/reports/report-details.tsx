import { formatCurrency } from "@/lib/currency-formatter"
import type { ReportSnapshot } from "@/lib/reports-api"

import { formatReportMonth } from "./report-helpers"
import styles from "./reports.module.css"

export function ReportDetails({ report }: { report: ReportSnapshot }) {
  const amount = (value: number | null, currency: string) =>
    value === null ? "No disponible" : formatCurrency(value, currency)
  return (
    <>
      <dl className={styles.facts}>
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
          <dd>{report.ccssRuleSetId ? `#${report.ccssRuleSetId}` : "Sin referencia conservada"}</dd>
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
    </>
  )
}
