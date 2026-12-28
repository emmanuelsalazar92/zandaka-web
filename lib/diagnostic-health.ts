import { z } from "zod"

export const diagnosticTimeoutMs = 4_000
export const diagnosticLifetimeMs = 120_000

export const checkIds = ["api", "sqlite", "exchangeRate", "reportArchive"] as const
type CheckId = (typeof checkIds)[number]

const observation = z.strictObject({
  id: z.enum(checkIds),
  state: z.enum(["ok", "degraded", "failed", "unknown"]),
  checkedAt: z.iso.datetime(),
  dataDate: z.iso.date().optional(),
})

const reportSchema = z
  .strictObject({
    checkedAt: z.iso.datetime(),
    checks: z.array(observation).length(checkIds.length),
  })
  .refine(
    ({ checkedAt, checks }) =>
      new Set(checks.map(({ id }) => id)).size === checkIds.length &&
      checks.every(
        (check) =>
          Date.parse(check.checkedAt) <= Date.parse(checkedAt) &&
          (check.id === "exchangeRate" || check.dataDate === undefined),
      ),
  )

export type DiagnosticReport = z.infer<typeof reportSchema>
export type DiagnosticCheck = z.infer<typeof observation>
export type HealthState = DiagnosticCheck["state"]
export type Outcome =
  | { kind: "report"; report: DiagnosticReport }
  | { kind: "timeout" | "transport" | "unavailable" | "invalid" }

export function checkExpires(report: DiagnosticReport, check: DiagnosticCheck, receivedAt: number) {
  const reportedAt = Date.parse(report.checkedAt)
  const ageAtReceipt = Math.max(reportedAt, receivedAt) - Date.parse(check.checkedAt)
  return receivedAt + diagnosticLifetimeMs - ageAtReceipt
}

export function findCheck(report: DiagnosticReport, id: CheckId) {
  return report.checks.find((check) => check.id === id)
}

export async function fetchDiagnostics(signal: AbortSignal): Promise<Outcome> {
  const response = await fetch("/api/health/summary", {
    cache: "no-store",
    credentials: "omit",
    signal,
    redirect: "manual",
  })
  if ([401, 403, 404].includes(response.status) || response.type === "opaqueredirect")
    return { kind: "unavailable" }
  if (response.status >= 500) return { kind: "transport" }
  if (!response.ok) return { kind: "invalid" }
  const payload: unknown = await response.json().catch(() => null)
  const parsed = reportSchema.safeParse(payload)
  return parsed.success ? { kind: "report", report: parsed.data } : { kind: "invalid" }
}
