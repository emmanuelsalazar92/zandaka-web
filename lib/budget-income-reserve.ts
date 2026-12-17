import { z } from "zod"

import { PLAN_USER_ID, PlanApiError, planRequest } from "@/lib/budget-plan-api"

const id = z.number().int().positive().safe()
const money = z.string().regex(/^\d+(?:\.\d+)?$/)
const ref = z.object({ transactionId: id, lineId: id })
const event = z.object({ kind: z.enum(["transfer", "fx"]), debit: ref, credit: ref, amount: money })
const annotation = z.object({
  origin: ref,
  amount: money,
  locationUnverified: z.boolean(),
  events: z.array(event),
})
const response = z.object({
  planId: z.guid(),
  planRevision: id,
  revision: z.number().int().nonnegative().safe(),
  month: z.string(),
  incomeMonth: z.string(),
  annotations: z.array(annotation),
  traces: z
    .array(
      z.object({
        lineId: id,
        date: z.string(),
        description: z.string(),
        originAccount: z.string().nullable(),
        credit: money,
        free: money,
        converted: money,
        remaining: money,
        locations: z
          .array(z.object({ accountId: id, accountName: z.string().nullable(), amount: money }))
          .nullable(),
      }),
    )
    .nullable(),
})
export type ReserveData = z.infer<typeof response>
export type ReserveAnnotation = z.infer<typeof annotation>
export type ReserveReference = z.infer<typeof ref>

export async function loadIncomeReserve(planId: string, signal: AbortSignal) {
  const data = response.parse(
    await planRequest(`/${planId}/income-reserve`, "GET", undefined, signal),
  )
  if (data.planId !== planId) throw new Error("Inconsistent budget")
  return data
}

export async function saveIncomeReserve(plan: ReserveData, annotations: ReserveAnnotation[]) {
  const raw = await planRequest(`/${plan.planId}/income-reserve`, "PUT", {
    userId: PLAN_USER_ID,
    planRevision: plan.planRevision,
    revision: plan.revision,
    annotations,
  })
  const result = response.safeParse(raw)
  if (
    !result.success ||
    result.data.planId !== plan.planId ||
    result.data.planRevision !== plan.planRevision ||
    ![plan.revision, plan.revision + 1].includes(result.data.revision) ||
    JSON.stringify(result.data.annotations) !==
      JSON.stringify(
        annotations.map(({ origin, amount, locationUnverified, events }) => ({
          origin,
          amount,
          locationUnverified,
          events: events.map(({ kind, debit, credit, amount }) => ({
            kind,
            debit,
            credit,
            amount,
          })),
        })),
      )
  )
    throw new PlanApiError(0, "INVALID_REPLY", true)
  return result.data
}
