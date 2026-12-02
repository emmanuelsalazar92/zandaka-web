import { TransactionsContent } from "@/components/transactions-content"
import { budgetClosePath } from "@/lib/budget-plan-close"

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { movementId, closePlan, source } = await searchParams
  const id =
    typeof movementId === "string" && /^[1-9][0-9]*$/.test(movementId) ? Number(movementId) : 0
  return (
    <TransactionsContent
      key={id}
      initialMovementId={Number.isSafeInteger(id) && id > 0 ? id : undefined}
      closingReturn={source === "budget-tracking" ? budgetClosePath(closePlan) : null}
    />
  )
}
