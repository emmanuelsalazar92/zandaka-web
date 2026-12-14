import { z } from "zod"

import type { ParsedTransaction } from "@/lib/bank-import"
import { importFingerprint } from "@/lib/import-batch"
import { TransferRequestError } from "@/lib/imported-transfer-api"

const storageKey = "zandaka-transfer-import-drafts-v1"
const positiveId = z.number().int().positive()
const bankFormat = z.enum(["grupo-mutual", "bac-credomatic"])
export type ImportBankFormat = z.infer<typeof bankFormat>

const storedRow = z.object({
  id: z.string().min(1),
  date: z.string(),
  description: z.string(),
  amount: z.number().finite(),
  currency: z.string(),
  type: z.enum(["INCOME", "EXPENSE", "TRANSFER", "ADJUSTMENT"]),
  accountId: z.string(),
  envelopeId: z.string(),
  status: z.enum(["valid", "warning", "error"]),
  statusMessage: z.string().optional(),
  appliedRuleName: z.string().optional(),
  sourceReference: z.string().optional(),
  sourceAmountText: z.string().optional(),
})
const draftSchema = z.object({
  row: storedRow,
  requestId: z.uuidv4(),
  bankFormat,
  similarDecisionKey: z.string().optional(),
  sent: z.boolean(),
  receiptId: positiveId.optional(),
})
export type TransferImportDraft = z.infer<typeof draftSchema>
export type TransferImportDrafts = Record<string, TransferImportDraft>

const previewRow = z.object({
  id: positiveId,
  date: z.string(),
  description: z.string(),
  amount: z.number().finite(),
  currency: z.enum(["CRC", "USD"]),
  accountName: z.string().nullable(),
  categoryName: z.string().nullable(),
})
const previewSchema = z.object({
  counterparts: z.array(previewRow).max(10),
  similar: z.array(previewRow).max(10),
})
export type TransferImportPreview = z.infer<typeof previewSchema>

export function loadTransferImportDrafts(): TransferImportDrafts {
  const raw = sessionStorage.getItem(storageKey)
  if (!raw) return {}
  return Object.fromEntries(
    z
      .array(draftSchema)
      .parse(JSON.parse(raw))
      .map((entry) => [entry.row.id, entry]),
  )
}

export function storeTransferImportDrafts(entries: TransferImportDrafts) {
  sessionStorage.setItem(storageKey, JSON.stringify(Object.values(entries)))
}

export function importMovementHref(id: number) {
  return `/transactions?source=import&movement=${id}`
}

export function canMarkTransfer(row: ParsedTransaction) {
  return (
    row.status === "valid" &&
    (row.currency === "CRC" || row.currency === "USD") &&
    ((row.type === "EXPENSE" && row.amount < 0) || (row.type === "INCOME" && row.amount > 0))
  )
}

function rowInput(row: ParsedTransaction, userId: number) {
  return {
    userId,
    date: row.date,
    accountId: Number(row.accountId),
    envelopeId: Number(row.envelopeId),
    currency: row.currency,
    type: row.type,
    amount: row.amount,
  }
}

async function transferImportRequest(path: string, body: object, signal: AbortSignal) {
  const response = await fetch(`/api/transactions/imported-transfer-rows${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal,
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new TransferRequestError(response.status)
  return response.json() as Promise<unknown>
}

export async function previewTransferRow(
  row: ParsedTransaction,
  userId: number,
  signal: AbortSignal,
) {
  return previewSchema.parse(await transferImportRequest("/preview", rowInput(row, userId), signal))
}

const creation = z.union([
  z.object({ id: positiveId }).transform(({ id }) => id),
  z
    .object({ transaction: z.object({ id: positiveId }) })
    .transform(({ transaction }) => transaction.id),
])
export function readCreatedMovementId(response: unknown) {
  return creation.parse(response)
}

export async function importMarkedTransfer(draft: TransferImportDraft, userId: number) {
  const { row } = draft
  const raw = await transferImportRequest(
    "",
    {
      ...rowInput(row, userId),
      requestId: draft.requestId,
      bankFormat: draft.bankFormat,
      allowSimilar: draft.similarDecisionKey === importFingerprint(row),
      sourceReference: row.sourceReference,
      sourceAmountText: row.sourceAmountText,
      description: row.description,
    },
    AbortSignal.timeout(20_000),
  )
  return readCreatedMovementId(raw)
}
