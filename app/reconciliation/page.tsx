import { ReconciliationContent } from "@/components/reconciliation-content"
import { budgetCloseCutoff, budgetClosePath } from "@/lib/budget-plan-close"
import { dashboardAccountId } from "@/lib/dashboard-period"

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const returnPath = budgetClosePath(params.closePlan)
  const cutoff = budgetCloseCutoff(params.cutoff)
  const accountId =
    typeof params.accountId === "string" ? dashboardAccountId(params.accountId) : null
  const detailId =
    typeof params.reconciliationId === "string" ? dashboardAccountId(params.reconciliationId) : null
  const closing =
    params.source === "budget-close" && accountId && cutoff && returnPath
      ? { accountId, cutoff, returnPath, detailId: detailId ? Number(detailId) : null }
      : undefined
  return (
    <ReconciliationContent
      key={closing ? `${closing.returnPath}:${accountId}:${cutoff}:${detailId}` : undefined}
      closing={closing}
    />
  )
}
