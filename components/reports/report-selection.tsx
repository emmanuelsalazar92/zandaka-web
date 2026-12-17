import { Download, ExternalLink } from "lucide-react"

import { Button } from "@/components/ui/button"
import { getReportPdfUrl, type ReportSnapshot } from "@/lib/reports-api"

import { formatSnapshotTimestamp, type ReportHistoryGroup } from "./report-helpers"

export function ReportSelection({
  groups,
  report,
  onSelect,
}: {
  groups: ReportHistoryGroup[]
  report: ReportSnapshot
  onSelect: (id: number) => void
}) {
  const years = new Map<string, ReportHistoryGroup[]>()
  for (const group of groups) {
    const year = group.reportMonth.slice(0, 4)
    const months = years.get(year) ?? []
    months.push(group)
    years.set(year, months)
  }
  const versions = groups.find(({ reportMonth }) => reportMonth === report.reportMonth)?.items ?? []
  const controlClass =
    "min-h-11 w-full min-w-0 rounded-xl border bg-card px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

  return (
    <section aria-label="Seleccionar reporte" className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between">
        <div className="grid min-w-0 gap-3 sm:flex sm:flex-wrap">
          <div className="min-w-0 space-y-1 text-sm font-medium sm:w-56">
            <label htmlFor="report-month" className="block">
              Mes del reporte
            </label>
            <select
              id="report-month"
              className={controlClass}
              value={report.reportMonth}
              onChange={(event) => {
                const next = groups.find(({ reportMonth }) => reportMonth === event.target.value)
                if (next) onSelect(next.items[0].id)
              }}
            >
              {[...years].map(([year, months]) => (
                <optgroup key={year} label={year}>
                  {months.map((month) => (
                    <option key={month.reportMonth} value={month.reportMonth}>
                      {month.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          {versions.length > 1 && (
            <div className="min-w-0 space-y-1 text-sm font-medium sm:w-56">
              <label htmlFor="report-version" className="block">
                Versión a consultar
              </label>
              <select
                id="report-version"
                className={controlClass}
                value={report.id}
                onChange={(event) => onSelect(Number(event.target.value))}
              >
                {versions.map((version) => (
                  <option key={version.id} value={version.id}>
                    Versión {version.version}
                    {version.isLatest ? " · Más reciente" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div role="group" aria-label="Acciones del PDF" className="flex min-w-0 flex-wrap gap-2">
          <Button asChild>
            <a
              href={getReportPdfUrl(report.id, "inline")}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink aria-hidden="true" className="size-4" />
              Abrir PDF
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={getReportPdfUrl(report.id, "attachment")}>
              <Download aria-hidden="true" className="size-4" />
              Descargar PDF
            </a>
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Saldos capturados el {formatSnapshotTimestamp(report.generatedAt)} · Costa Rica
      </p>
    </section>
  )
}
