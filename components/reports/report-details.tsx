import { formatCurrency } from "@/lib/currency-formatter"
import type { ReportSnapshot } from "@/lib/reports-api"

import { formatReportMonth } from "./report-helpers"
import styles from "./reports.module.css"

export function ReportDetails({ report }: { report: ReportSnapshot }) {
  const source =
    new Map([
      ["stored", "Registro de Zandaka"],
      ["api", "tipodecambio.paginasweb.cr"],
      ["manual", "Manual"],
      ["none", "Sin cotización"],
    ]).get(report.rateSource ?? "") ?? "Sin registro"
  const reference = (id?: number | null, revision?: string | null) =>
    id
      ? "#" + id + (revision ? " · " + revision : "")
      : report.capturedOn
        ? "No aplica"
        : "Sin registro"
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
              : "1 USD = " + amount(report.exchangeRateUsed, "CRC")}
          </dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd>
            {{ DRAFT: "Borrador", FINALIZED: "Finalizado", ARCHIVED: "Archivado" }[report.status]}
          </dd>
        </div>
        <div>
          <dt>Corte de saldos (Costa Rica)</dt>
          <dd>{report.capturedOn ?? "Sin registro"}</dd>
        </div>
        <div>
          <dt>Origen de la cotización</dt>
          <dd>
            {source}
            {report.exchangeRateId ? " #" + report.exchangeRateId : ""}
          </dd>
        </div>
        <div>
          <dt>Fecha efectiva</dt>
          <dd>
            {report.rateEffectiveDate ??
              (report.rateSource === "none" ? "No aplica" : "Sin registro")}
          </dd>
        </div>
        <div>
          <dt>CCSS</dt>
          <dd>{reference(report.ccssRuleSetId, report.ccssRevision)}</dd>
        </div>
        <div>
          <dt>Renta</dt>
          <dd>{reference(report.incomeTaxRuleSetId, report.incomeTaxRevision)}</dd>
        </div>
      </dl>
      {report.notes && <p className="mt-4 whitespace-pre-wrap">{report.notes}</p>}
    </>
  )
}
