import { z } from "zod"

export const diagnosticTimeoutMs = 4_000
export const diagnosticLifetimeMs = 120_000

const scopes = {
  api: "process-response",
  sqlite: "ledger-single-row-read",
  exchangeRate: "dashboard-reference-accounting-date",
  reportArchive: "archive-single-header-sample",
} as const
export const checkIds = ["api", "sqlite", "exchangeRate", "reportArchive"] as const
type CheckId = (typeof checkIds)[number]

const reasonDetails = {
  API_REACHED: ["api", "ok", "Respondió al diagnóstico."],
  SQLITE_READ_OK: ["sqlite", "ok", "Lectura del libro confirmada."],
  SQLITE_UNAVAILABLE: ["sqlite", "failed", "El libro no pudo leerse."],
  FX_CURRENT: ["exchangeRate", "ok", "Cotización vigente."],
  FX_STALE: ["exchangeRate", "degraded", "La cotización tiene dos días o más."],
  FX_TIMEOUT: [
    "exchangeRate",
    "degraded",
    "La fuente agotó el plazo. Se conserva su última fecha.",
  ],
  FX_SOURCE_UNAVAILABLE: [
    "exchangeRate",
    "degraded",
    "La fuente está indisponible. Se conserva su última fecha.",
  ],
  FX_DATE_UNVERIFIED: ["exchangeRate", "unknown", "No se pudo confirmar la cotización."],
  FX_UNAVAILABLE: ["exchangeRate", "unknown", "La fuente no entregó una cotización verificable."],
  FX_TIMEOUT_NO_OBSERVATION: [
    "exchangeRate",
    "unknown",
    "La fuente agotó el plazo sin una cotización previa.",
  ],
  ARCHIVE_SAMPLE_OK: ["reportArchive", "ok", "Lectura de una cabecera confirmada."],
  ARCHIVE_EMPTY: ["reportArchive", "ok", "El archivo está disponible y vacío."],
  ARCHIVE_INVALID: ["reportArchive", "failed", "La cabecera consultada no es válida."],
  ARCHIVE_UNAVAILABLE: ["reportArchive", "failed", "El archivo no pudo leerse."],
  SQLITE_REQUIRED: ["reportArchive", "unknown", "La lectura depende de SQLite."],
} as const

const observation = z.object({
  id: z.enum(checkIds),
  scope: z.string(),
  state: z.enum(["ok", "degraded", "failed", "unknown"]),
  reasonCode: z.enum(Object.keys(reasonDetails) as [keyof typeof reasonDetails]),
  checkedAt: z.iso.datetime(),
  dataDate: z.iso.date().optional(),
})

const reportSchema = z
  .object({ checkedAt: z.iso.datetime(), checks: z.array(observation).length(checkIds.length) })
  .refine(
    ({ checkedAt, checks }) =>
      new Set(checks.map(({ id }) => id)).size === checkIds.length &&
      checks.every((check) => {
        const [id, state] = reasonDetails[check.reasonCode]
        return (
          id === check.id &&
          state === check.state &&
          check.scope === scopes[id] &&
          Date.parse(check.checkedAt) <= Date.parse(checkedAt) &&
          (id === "exchangeRate" || check.dataDate === undefined)
        )
      }),
  )

export type DiagnosticReport = z.infer<typeof reportSchema>
export type DiagnosticCheck = z.infer<typeof observation>
export type HealthState = DiagnosticCheck["state"]
export type Outcome =
  | { kind: "report"; report: DiagnosticReport }
  | { kind: "timeout" | "transport" | "restricted" | "disabled" | "invalid" }

export const checkMessage = (check: DiagnosticCheck) => reasonDetails[check.reasonCode][2]

export function checkExpires(report: DiagnosticReport, check: DiagnosticCheck, receivedAt: number) {
  const reportedAt = Date.parse(report.checkedAt)
  const ageAtReceipt = Math.max(reportedAt, receivedAt) - Date.parse(check.checkedAt)
  return receivedAt + diagnosticLifetimeMs - ageAtReceipt
}

export function findCheck(report: DiagnosticReport, id: CheckId) {
  return report.checks.find((check) => check.id === id)
}

export async function fetchDiagnostics(
  signal: AbortSignal,
  operatorToken?: string,
): Promise<Outcome> {
  const response = await fetch("/api/diagnostics/health", {
    cache: "no-store",
    credentials: "omit",
    headers: operatorToken ? { Authorization: `Bearer ${operatorToken}` } : undefined,
    signal,
    redirect: "manual",
  })
  if (response.status === 401 || response.status === 403 || response.type === "opaqueredirect")
    return { kind: "restricted" }
  if (response.status === 404) return { kind: "disabled" }
  if (response.status >= 500) return { kind: "transport" }
  if (!response.ok) return { kind: "invalid" }
  const payload: unknown = await response.json().catch(() => null)
  const parsed = reportSchema.safeParse(payload)
  return parsed.success ? { kind: "report", report: parsed.data } : { kind: "invalid" }
}
