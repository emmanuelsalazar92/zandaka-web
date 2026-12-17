import { z } from "zod"

const id = z.number().int().positive()
const side = z.object({
  id,
  lineId: id,
  date: z.string(),
  description: z.string(),
  type: z.enum(["EXPENSE", "INCOME"]),
  accountId: id,
  accountName: z.string().nullable(),
  envelopeId: id,
  categoryName: z.string().nullable(),
  currency: z.enum(["CRC", "USD"]),
  amount: z.number().finite(),
})
const candidate = side.extend({ previousLinkId: id.nullable() })
const candidates = z.object({
  anchor: side,
  items: z.array(candidate).max(10),
  page: id,
  pageSize: z.literal(10),
  hasNext: z.boolean(),
})
const receipt = z.object({
  id,
  state: z.enum(["linked", "unlinked"]),
  outflow: side,
  inflow: side,
})

export type TransferSide = z.infer<typeof side>
export type TransferCandidate = z.infer<typeof candidate>
export type TransferCandidates = z.infer<typeof candidates>
export type TransferIntent = {
  userId: number
  outflowId: number
  inflowId: number
  previousLinkId: number | null
}

export class TransferRequestError extends Error {
  constructor(readonly status: number) {
    super("Imported transfer request failed")
  }
}

export async function searchTransferCandidates(
  id: number,
  userId: number,
  filters: { days: number; q: string; page: number },
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    userId: String(userId),
    days: String(filters.days),
    q: filters.q,
    page: String(filters.page),
  })
  const response = await fetch(`/api/transactions/${id}/imported-transfer-candidates?${query}`, {
    cache: "no-store",
    signal,
  })
  if (!response.ok) throw new TransferRequestError(response.status)
  const page = candidates.parse(await response.json())
  if (
    page.anchor.id !== id ||
    page.page !== filters.page ||
    new Set(page.items.map((item) => item.id)).size !== page.items.length ||
    page.items.some(
      (item) =>
        item.id === id ||
        item.type === page.anchor.type ||
        item.accountId === page.anchor.accountId ||
        item.currency !== page.anchor.currency ||
        item.amount !== -page.anchor.amount,
    )
  ) {
    throw new Error("Inconsistent transfer candidates")
  }
  return page
}

async function writeTransfer(path: string, body: object) {
  const response = await fetch(`/api/transactions/imported-transfer-links${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new TransferRequestError(response.status)
  return receipt.parse(await response.json())
}

export async function confirmTransfer(intent: TransferIntent) {
  const saved = await writeTransfer("", intent)
  if (saved.outflow.id !== intent.outflowId || saved.inflow.id !== intent.inflowId)
    throw new Error("Inconsistent transfer confirmation")
  if (saved.state !== "linked") throw new TransferRequestError(409)
}

export async function unlinkTransfer(linkId: number, userId: number) {
  const saved = await writeTransfer(`/${linkId}/unlink`, { userId })
  if (saved.id !== linkId || saved.state !== "unlinked")
    throw new Error("Inconsistent transfer unlink confirmation")
}
