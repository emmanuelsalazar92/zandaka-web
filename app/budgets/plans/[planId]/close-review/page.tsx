import { BudgetPlanClose } from "@/components/budgets/plan-close"

export default async function BudgetClosePage({ params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params
  return <BudgetPlanClose key={planId} planId={planId} />
}
