import { z } from "zod"

import { planRequest } from "@/lib/budget-plan-api"
import { dashboardMonthRange } from "@/lib/dashboard-period"

const id = z.number().int().positive().safe()
const date = z.iso.date()
const amount = z.string().regex(/^-?\d+(?:\.\d+)?$/)
const currency = z.enum(["CRC", "USD"])
const envelope = z.object({
  accountId: id,
  accountName: z.string(),
  envelopeId: id,
  categoryName: z.string(),
  currency,
})
const payload = z.object({
  planId: z.guid(),
  month: z.string(),
  from: date,
  to: date,
  cutoff: date.nullable(),
  reviewedAt: z.iso.datetime(),
  state: z.enum(["future", "in-progress", "past"]),
  balances: z
    .object({
      totals: z.array(z.object({ currency, amount })),
      envelopes: z.array(envelope.extend({ amount })),
    })
    .nullable(),
  reconciliations: z
    .array(
      z.object({
        id,
        name: z.string(),
        currency,
        status: z.enum(["open", "missing", "balanced", "unverified"]),
        reconciliationId: id.nullable(),
        date: date.nullable(),
      }),
    )
    .nullable(),
  differences: z
    .object({
      rows: z.array(
        envelope.extend({
          kind: z.enum(["unverified", "unassigned", "overspent", "unplanned"]),
          amount: amount.nullable(),
        }),
      ),
      unmappedCount: z.number().int().nonnegative(),
      unverified: z.boolean(),
      planIncomplete: z.boolean(),
    })
    .nullable(),
})
export type BudgetClose = z.infer<typeof payload>

export function budgetClosePath(value: unknown) {
  const parsed = z.guid().safeParse(value)
  return parsed.success ? `/budgets/plans/${parsed.data}/close-review` : null
}
export function budgetCloseCutoff(value: unknown) {
  const parsed = date.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

export async function loadBudgetClose(planId: string, signal: AbortSignal) {
  const result = payload.parse(
    await planRequest(`/${encodeURIComponent(planId)}/close-review`, "GET", undefined, signal),
  )
  const { from, to } = dashboardMonthRange(result.month)
  if (
    result.planId !== planId ||
    result.from !== from ||
    result.to !== to ||
    (result.state === "future") !== (result.cutoff === null) ||
    (result.state === "past" && result.cutoff !== to) ||
    (result.cutoff !== null && (result.cutoff < from || result.cutoff > to))
  )
    throw new Error("Inconsistent closing review")
  return result
}
