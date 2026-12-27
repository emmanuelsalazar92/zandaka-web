import Decimal from "decimal.js"

import type { PlanCalculation } from "@/lib/budget-plan"
import { formatCurrency } from "@/lib/currency-formatter"
import { decimal } from "@/lib/money"

/** Plan calculations can have more significant digits than user-entered amounts. */
export function planDecimal(value: string) {
  return decimal(new Decimal(value))
}

export function groupBalanceView(group: PlanCalculation["groups"][number]) {
  const cap = planDecimal(group.cap)
  const assigned = planDecimal(group.assigned)
  const free = planDecimal(group.free)
  const over = free.lt(0)
  const magnitude = free.abs()
  const subcent = !free.isZero() && magnitude.toDecimalPlaces(2).isZero()
  const visible = cap.toDecimalPlaces(2).minus(assigned.toDecimalPlaces(2))
  let detail = null
  if (subcent || !visible.eq(free.toDecimalPlaces(2))) {
    const operands = over ? [assigned, cap] : [cap, assigned]
    const exact = (v: Decimal) => v.toFixed(Math.max(2, v.dp())).replace(".", ",")
    detail = [cap, assigned, magnitude].every((v) => v.dp() <= 6)
      ? `Antes de redondear (USD) · ${exact(operands[0])} − ${exact(operands[1])} = ${exact(magnitude)}`
      : "La diferencia se calcula antes de redondear los importes a centavos."
  }
  return {
    over,
    label: over ? "Exceso" : "Libre",
    amount: subcent ? "menos de USD 0,01" : formatPlanMoney(magnitude.toFixed()),
    detail,
  }
}

/** Formatting is the last step; displayed cents are never fed back into plan calculations. */
export function formatPlanMoney(value: string | null, currency = "USD"): string {
  if (value === null) return "Por confirmar"
  try {
    return formatCurrency(Number(planDecimal(value).toFixed(2)), currency)
  } catch {
    return "Por confirmar"
  }
}
