import { IncomeReserve } from "@/components/budgets/income-reserve"

export default async function IncomeReservePage({
  params,
}: {
  params: Promise<{ planId: string }>
}) {
  const { planId } = await params
  return <IncomeReserve key={planId} planId={planId} />
}
